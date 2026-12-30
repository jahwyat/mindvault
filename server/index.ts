import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import fastifyStatic from "@fastify/static";
import fastifyWebsocket from "@fastify/websocket";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { openDb } from "./db.ts";
import { appleCreate, appleFrom, appleLinkExisting, appleNonce, appleSignIn, confirmDelete, linkApple, revokeApple, verifyAppleToken } from "./apple.ts";
import { isLocal } from "./net.ts";
import { blockPlayer, blockedList, deleteAccount, nameAllowed, reportPlayer, unblockPlayer, isAdmin, openReports, resolveReport } from "./safety.ts";
import { initPasskeys, listPasskeys, loginFinish, loginOptions, registerFinish, registerOptions, removePasskey, rpFrom } from "./passkeys.ts";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { importContent, loadContentCached } from "./content.ts";
import { GameError } from "./engine.ts";
import { authenticate, canRate, cleanName, cleanPin, createProfile, forgetDevice, getAvatar, getProfile, loginWithPin, lookupPlayer, playerCard, recentRuns, removeAvatar, renameProfile, setAvatar, setPin, signOutOthers, confirmPin } from "./profiles.ts";
import { RoomManager } from "./coop.ts";
import { giftItem, markGiftsSeen, buyLifelines, equip, openCase, shopState } from "./shop.ts";
import { mysteryDay, mysteryGuess } from "./mystery.ts";
import { answerTrail, joinTrail, scratchTrail, setOut, towTrail, trailView } from "./trail.ts";
import { mySubmissions, submitQuestion } from "./submissions.ts";
import { friendRemove, friendRequest, friendRespond, friendsState } from "./friends.ts";
import { answer, cancel, challenge, getMatch, listMatches, nextQuestion, respond, vsInbox } from "./vs.ts";
import type { QuestionDraft } from "../shared/submissions.ts";
import { isLifeline } from "../shared/lifelines.ts";
import type { Slot } from "../shared/cosmetics.ts";
import { gmailSender, reportMailer, submissionMailer } from "./mail.ts";
import { SqliteQuestionSource, rateQuestion, relearnDifficulty } from "./questions.ts";
import { apnsDeliver, pushTo, removePushToken, savePushToken } from "./push.ts";
import { RunManager } from "./runs.ts";
import type { Category, ReportAction, ServerConfig } from "../shared/types.ts";

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? "127.0.0.1";
/** Public address for invite/link QR codes, e.g. http://203.0.113.5:3001 (set on the Pi). */
const PUBLIC_URL = process.env.PUBLIC_URL?.replace(/\/$/, "") || null;

const db = openDb();
initPasskeys(db);
const rp = rpFrom(PUBLIC_URL);
const apple = appleFrom(process.env.APPLE_AUDIENCE);
/** Raise this to make older installs of the iPhone app ask for an update. */
const MIN_APP = 1;
/** Where the iPhone app's own bundled pages run from. TEST_ORIGIN is for trying the app build on a PC. */
const APP_ORIGINS = new Set(["capacitor://localhost", process.env.TEST_ORIGIN]);

// Content packs on disk are the source of truth; sync them into the DB on every boot.
const content = loadContentCached();
const errors = content.issues.filter((i) => i.level === "error");
const report = importContent(db, content);
console.log(
  `[content] ${content.questions.length} questions loaded (${report.inserted} new, ${report.updated} updated, ${report.retired} retired)` +
    (errors.length ? `, ${errors.length} skipped with errors — run npm run content:check` : ""),
);

// Questions' stars adjust to how often players actually get them right.
console.log(`[content] difficulty learned from play for ${relearnDifficulty(db)} questions`);
setInterval(() => relearnDifficulty(db), 60 * 60_000).unref();

const mailReport = reportMailer(db, gmailSender());
const mailSubmission = submissionMailer(db, gmailSender());
const deliver = apnsDeliver();
const source = new SqliteQuestionSource(db);
const runs = new RunManager(db, source);
const rooms = new RoomManager(db, source);
// Only believe X-Forwarded-For from the local reverse proxy (Caddy in Docker); port 3001 is also open directly,
// where a forged header would slip past the PIN-guessing limits.
const app = Fastify({ logger: false, trustProxy: ["127.0.0.1", "172.16.0.0/12"] });
// Game messages are tiny; without a cap one socket could send 100 MB at a time.
await app.register(fastifyWebsocket, { options: { maxPayload: 16 * 1024 } });

// A ceiling on every change from one address, on top of the tighter per-action limits.
app.addHook("onRequest", async (req, reply) => {
  reply.header("x-content-type-options", "nosniff").header("x-frame-options", "DENY").header("referrer-policy", "same-origin");
  // The socket's own address, not the forwarded one: this is about who reached the port.
  if (!isLocal(req.socket.remoteAddress ?? "")) {
    if (PUBLIC_URL && req.method === "GET" && !req.url.startsWith("/api/")) return reply.redirect(PUBLIC_URL + req.url);
    return reply.status(403).send({ error: "Use https://mindvault.lol" });
  }
  const origin = req.headers.origin;
  if (origin && APP_ORIGINS.has(origin)) {
    reply.header("access-control-allow-origin", origin).header("vary", "origin");
    if (req.method === "OPTIONS")
      return reply.header("access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE").header("access-control-allow-headers", "content-type, x-profile-id, x-profile-token").header("access-control-max-age", "86400").status(204).send();
  }
  if (req.method === "OPTIONS") return;
  if (req.method !== "GET" && req.method !== "HEAD") limit(req, "write", 900);
  else if (req.url.startsWith("/api/")) limit(req, "read", 3000);
  if (req.protocol === "https") reply.header("strict-transport-security", "max-age=15552000");
});

const fromApp = (req: FastifyRequest) => !!req.headers.origin && APP_ORIGINS.has(req.headers.origin);
// The app has no wagers, so its menu badge mustn't count them.
app.addHook("preSerialization", async (req, _reply, body: any) => {
  const p = body?.inbox ? body : body?.profile;
  if (p?.inbox && fromApp(req)) p.inbox.vs = vsInbox(db, p.id, true);
  return body;
});

app.setErrorHandler((err, _req, reply) => {
  if (err instanceof GameError) return reply.status(err.status).send({ error: err.message, code: err.code });
  const status = (err as { statusCode?: number }).statusCode;
  if (status && status < 500) return reply.status(status).send({ error: (err as Error).message });
  console.error(err);
  return reply.status(500).send({ error: "something went wrong" });
});

// The device key also lives in a long-lived HttpOnly cookie. Browsers wipe it far less often than
// localStorage (Safari clears script storage after 7 days without a visit), so returning players
// stay signed in, and a wiped localStorage is restored from it via /api/session.
const KEY_COOKIE = "mv_key";
function readKeyCookie(req: FastifyRequest): { id: string; token: string } | null {
  const raw = req.headers.cookie?.split(/;\s*/).find((c) => c.startsWith(KEY_COOKIE + "="));
  const [id, token] = raw ? decodeURIComponent(raw.slice(KEY_COOKIE.length + 1)).split(".") : [];
  return id && token ? { id, token } : null;
}
function setKeyCookie(reply: FastifyReply, id: string, token: string) {
  reply.header("set-cookie", `${KEY_COOKIE}=${encodeURIComponent(`${id}.${token}`)}; Path=/; Max-Age=${10 * 365 * 86400}; HttpOnly; SameSite=Lax${reply.request.protocol === "https" ? "; Secure" : ""}`);
}
function clearKeyCookie(reply: FastifyReply) {
  reply.header("set-cookie", `${KEY_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
}
/** The device key of whoever is calling (header first, then cookie). */
function callerToken(req: FastifyRequest): string | null {
  return (req.headers["x-profile-token"] as string | undefined) ?? readKeyCookie(req)?.token ?? null;
}

function auth(req: FastifyRequest): string {
  const fromHeaders = authenticate(db, req.headers["x-profile-id"] as string, req.headers["x-profile-token"] as string);
  if (fromHeaders) return fromHeaders;
  const c = readKeyCookie(req);
  const fromCookie = c && authenticate(db, c.id, c.token);
  if (!fromCookie) throw new GameError("unknown profile", 401);
  return fromCookie;
}

// {"name":{"toString":1}} turns any String(value) into a crash, so no body may carry those keys.
app.addHook("preValidation", async (req) => {
  if (req.body && /"(toString|valueOf)":/.test(JSON.stringify(req.body))) throw new GameError("Bad request.");
});

// PIN attempts are capped per IP as well as per account, so PINs can't be brute-forced.
const attempts = new Map<string, { n: number; resetAt: number }>();
setInterval(() => {
  for (const [k, a] of attempts) if (a.resetAt < Date.now()) attempts.delete(k);
}, 10 * 60_000).unref();
function limit(req: FastifyRequest, bucket: string, max: number) {
  const k = `${bucket}:${req.ip}`;
  const now = Date.now();
  const a = attempts.get(k);
  if (!a || a.resetAt < now) attempts.set(k, { n: 1, resetAt: now + 10 * 60_000 });
  else if (++a.n > max) throw new GameError("Too many attempts. Try again in a few minutes.", 429);
}

const countCategories = (): Category[] =>
  db
    .prepare(
      `SELECT c.id, c.name, c.icon, c.color, COUNT(q.id) AS questionCount
       FROM categories c LEFT JOIN questions q ON q.category_id = c.id AND q.status = 'approved'
       GROUP BY c.id HAVING questionCount > 0 ORDER BY c.sort`,
    )
    .all()
    .map((r) => ({ ...r }) as unknown as Category);

// Counting ~160k questions takes 0.7s on the Pi and every app launch asks first, so keep the answer a while.
let categoryCache = { at: Date.now(), list: countCategories() };
const categoryList = (): Category[] => {
  if (Date.now() - categoryCache.at > 10 * 60_000) categoryCache = { at: Date.now(), list: countCategories() };
  return categoryCache.list;
};

const validCategories = (raw: unknown): string[] => {
  const valid = new Set(categoryList().map((c) => c.id));
  return [...new Set(Array.isArray(raw) ? raw : [])].filter((c): c is string => typeof c === "string" && valid.has(c));
};

app.get("/api/categories", async () => categoryList());

app.get("/api/config", async (): Promise<ServerConfig> => ({ publicUrl: PUBLIC_URL, passkeyHost: rp?.id ?? null, apple: !!apple, minApp: MIN_APP }));

/** Restore this browser's device key from the cookie (e.g. after localStorage was cleared). */
app.get("/api/session", async (req, reply) => {
  const c = readKeyCookie(req);
  if (!c || !authenticate(db, c.id, c.token)) return reply.status(404).send({ error: "no session" });
  return c;
});

// ---- accounts: name + 4-digit PIN ----
const badName = { error: "Names are 1–20 characters." };
const slurName = { error: "That name isn't allowed. Try another." };
const badPin = { error: "PINs are 4 digits." };

app.get<{ Params: { name: string } }>("/api/players/:name", async (req, reply) => {
  limit(req, "lookup", 60);
  const name = cleanName(req.params.name);
  if (!name) return reply.status(400).send(badName);
  return lookupPlayer(db, name);
});

app.get<{ Params: { id: string } }>("/api/players/id/:id", async (req) => {
  const me = auth(req);
  limit(req, "card", 240);
  return playerCard(db, me, req.params.id);
});

app.post<{ Body: { name?: string; pin?: string; device?: string } }>("/api/profiles", async (req, reply) => {
  limit(req, "signup", 10);
  const name = cleanName(req.body?.name);
  if (!name) return reply.status(400).send(badName);
  if (!nameAllowed(name)) return reply.status(400).send(slurName);
  const pin = cleanPin(req.body?.pin);
  if (!pin) return reply.status(400).send(badPin);
  const created = createProfile(db, name, pin, String(req.body?.device ?? ""));
  setKeyCookie(reply, created.profile.id, created.token);
  return created;
});

app.post<{ Body: { name?: string; pin?: string; device?: string } }>("/api/login", async (req, reply) => {
  limit(req, "login", 20);
  const name = cleanName(req.body?.name);
  if (!name) return reply.status(400).send(badName);
  const pin = cleanPin(req.body?.pin);
  if (!pin) return reply.status(400).send(badPin);
  const signedIn = loginWithPin(db, name, pin, String(req.body?.device ?? ""), req.ip);
  setKeyCookie(reply, signedIn.profile.id, signedIn.token);
  return signedIn;
});

app.put<{ Body: { pin?: string; current?: string } }>("/api/profiles/me/pin", async (req, reply) => {
  const id = auth(req);
  const pin = cleanPin(req.body?.pin);
  if (!pin) return reply.status(400).send(badPin);
  limit(req, "login", 20);
  confirmPin(db, id, req.body?.current, req.ip);
  setPin(db, id, pin);
  return getProfile(db, id);
});

// ---- passkeys: Face ID / Windows Hello ----
const passkeyRp = () => {
  if (!rp) throw new GameError("Face ID sign-in isn't available on this server.", 404);
  return rp;
};

app.post("/api/passkeys/register/options", async (req) => registerOptions(db, auth(req), passkeyRp()));

app.post<{ Body: { response: RegistrationResponseJSON; device?: string } }>("/api/passkeys/register", async (req) => {
  const id = auth(req);
  await registerFinish(db, id, req.body?.response, String(req.body?.device ?? ""), passkeyRp());
  return listPasskeys(db, id);
});

app.post("/api/passkeys/login/options", async (req) => {
  limit(req, "passkey", 30);
  return loginOptions(passkeyRp());
});

app.post<{ Body: { id?: string; response: AuthenticationResponseJSON; device?: string } }>("/api/passkeys/login", async (req, reply) => {
  limit(req, "login", 20);
  const signedIn = await loginFinish(db, String(req.body?.id ?? ""), req.body?.response, String(req.body?.device ?? ""), passkeyRp());
  setKeyCookie(reply, signedIn.profile.id, signedIn.token);
  return signedIn;
});

app.get("/api/passkeys", async (req) => listPasskeys(db, auth(req)));

app.delete<{ Params: { id: string } }>("/api/passkeys/:id", async (req) => {
  const me = auth(req);
  removePasskey(db, me, req.params.id);
  return listPasskeys(db, me);
});

app.post<{ Body: { passkey?: string | null; pin?: string } }>("/api/devices/signout-others", async (req) => {
  const id = auth(req);
  limit(req, "login", 20);
  confirmPin(db, id, req.body?.pin, req.ip);
  signOutOthers(db, id, callerToken(req)!, req.body?.passkey ?? null);
  // Signed-out phones stop getting invites; this one re-registers when the app next opens.
  db.prepare("DELETE FROM push_tokens WHERE profile_id = ?").run(id);
  return { ok: true };
});

app.post<{ Body: { token?: string } }>("/api/push", async (req) => {
  const id = auth(req);
  limit(req, "push", 100);
  savePushToken(db, id, req.body?.token);
  return { ok: true };
});
app.delete<{ Body: { token?: string } }>("/api/push", async (req) => {
  removePushToken(db, auth(req), req.body?.token);
  return { ok: true };
});

app.post("/api/logout", async (req, reply) => {
  const token = callerToken(req);
  if (token) forgetDevice(db, token);
  clearKeyCookie(reply);
  return { ok: true };
});

app.get("/api/profiles/me", async (req, reply) => {
  const id = auth(req);
  // Players from before the cookie existed get one on their next visit.
  const headerToken = req.headers["x-profile-token"] as string | undefined;
  if (headerToken && readKeyCookie(req)?.token !== headerToken) setKeyCookie(reply, id, headerToken);
  return getProfile(db, id);
});

app.patch<{ Body: { name?: string } }>("/api/profiles/me", async (req, reply) => {
  const id = auth(req);
  const name = cleanName(req.body?.name);
  if (!name) return reply.status(400).send({ error: "name must be 1–20 characters" });
  if (!nameAllowed(name)) return reply.status(400).send(slurName);
  renameProfile(db, id, name);
  return getProfile(db, id);
});

app.get("/api/profiles/me/runs", async (req) => recentRuns(db, auth(req)));

app.put<{ Body: { image?: string } }>("/api/profiles/me/avatar", { bodyLimit: 600_000 }, async (req) => {
  const id = auth(req);
  limit(req, "avatar", 30);
  setAvatar(db, id, String(req.body?.image ?? ""));
  return getProfile(db, id);
});
app.delete("/api/profiles/me/avatar", async (req) => {
  const id = auth(req);
  removeAvatar(db, id);
  return getProfile(db, id);
});
app.get<{ Params: { id: string } }>("/api/avatars/:id", async (req, reply) => {
  const a = getAvatar(db, req.params.id);
  if (!a) return reply.status(404).send({ error: "no picture" });
  // URLs carry ?v=<version>, so a picture never changes under the same URL.
  return reply
    .header("content-type", a.mime)
    .header("cache-control", "public, max-age=31536000, immutable")
    .header("x-content-type-options", "nosniff")
    .header("content-security-policy", "default-src 'none'")
    .send(Buffer.from(a.data));
});

// ---- friends & VS ----
app.get("/api/friends", async (req) => friendsState(db, auth(req)));
app.post<{ Body: { name?: string; id?: string } }>("/api/friends/request", async (req) => {
  const id = auth(req);
  limit(req, "friend-request", 60);
  return friendRequest(db, id, String(req.body?.name ?? ""), req.body?.id);
});
app.post<{ Body: { id?: string; accept?: boolean } }>("/api/friends/respond", async (req) => friendRespond(db, auth(req), String(req.body?.id ?? ""), req.body?.accept === true));
app.delete<{ Params: { id: string } }>("/api/friends/:id", async (req) => friendRemove(db, auth(req), req.params.id));
app.get("/api/vs", async (req) => listMatches(db, auth(req), fromApp(req)));
app.get<{ Params: { id: string } }>("/api/vs/:id", async (req) => getMatch(db, auth(req), req.params.id));
app.post<{ Body: { opponent?: string; wager?: number; categories?: string[] } }>("/api/vs", async (req) => {
  const id = auth(req);
  limit(req, "vs-challenge", 60);
  return challenge(db, source, id, String(req.body?.opponent ?? ""), Number(req.body?.wager ?? 0), req.body?.categories ?? [], fromApp(req));
});
app.post<{ Params: { id: string }; Body: { accept?: boolean } }>("/api/vs/:id/respond", async (req) => respond(db, auth(req), req.params.id, req.body?.accept === true));
app.post<{ Params: { id: string } }>("/api/vs/:id/cancel", async (req) => cancel(db, auth(req), req.params.id));
app.post<{ Params: { id: string } }>("/api/vs/:id/next", async (req) => nextQuestion(db, source, auth(req), req.params.id));
app.post<{ Params: { id: string }; Body: { choice?: number | null } }>("/api/vs/:id/answer", async (req) => answer(db, auth(req), req.params.id, req.body?.choice ?? null));

// ---- player-written questions ----
app.get("/api/questions/mine", async (req) => mySubmissions(db, auth(req)));
app.post<{ Body: QuestionDraft }>("/api/questions/submit", async (req) => {
  const id = auth(req);
  limit(req, "submit-question", 40);
  const mine = submitQuestion(db, id, req.body ?? ({} as QuestionDraft));
  void mailSubmission(id); // not awaited, like report emails
  return mine;
});

// ---- daily mystery ----
app.get<{ Querystring: { day?: string } }>("/api/mystery", async (req) => mysteryDay(db, auth(req), req.query.day));
app.post<{ Body: { name?: string; day?: string } }>("/api/mystery/guess", async (req) => {
  const id = auth(req);
  limit(req, "mystery", 300);
  return mysteryGuess(db, id, String(req.body?.name ?? ""), req.body?.day);
});

// ---- mystery trail ----
app.get("/api/trail", async (req) => trailView(db, auth(req)));
app.post("/api/trail/join", async (req) => joinTrail(db, auth(req)));
app.post("/api/trail/set-out", async (req) => setOut(db, auth(req)));
app.post("/api/trail/scratch", async (req) => scratchTrail(db, auth(req)));
app.post("/api/trail/tow", async (req) => towTrail(db, auth(req)));
app.post<{ Body: { choice?: number | null } }>("/api/trail/answer", async (req) => {
  const id = auth(req);
  limit(req, "trail", 300);
  const c = req.body?.choice;
  return answerTrail(db, id, typeof c === "number" && Number.isInteger(c) && c >= 0 && c < 4 ? c : null);
});

// ---- shop ----
app.get("/api/shop", async (req) => shopState(db, auth(req)));
app.post<{ Body: { slot?: Slot; itemId?: string | null } }>("/api/shop/equip", async (req) =>
  equip(db, auth(req), req.body?.slot as Slot, req.body?.itemId ?? null),
);
app.post<{ Body: { kind?: string; qty?: number } }>("/api/shop/lifeline", async (req) => buyLifelines(db, auth(req), req.body?.kind, req.body?.qty));
app.post<{ Body: { caseId?: string; free?: boolean } }>("/api/shop/open", async (req) =>
  openCase(db, auth(req), String(req.body?.caseId ?? ""), req.body?.free === true),
);

// ---- solo runs ----
app.post<{ Body: { categories?: string[] } }>("/api/runs", async (req) => {
  limit(req, "run", 60);
  const id = auth(req);
  const cats = validCategories(req.body?.categories);
  if (!cats.length) throw new GameError("pick at least one category");
  return runs.start(id, cats);
});

app.post<{ Params: { id: string }; Body: { choice?: number | null } }>("/api/runs/:id/answer", async (req) =>
  runs.answer(auth(req), req.params.id, req.body?.choice ?? null),
);

app.post<{ Params: { id: string }; Body: { kind?: string } }>("/api/runs/:id/lifeline", async (req) => {
  const kind = req.body?.kind;
  if (!isLifeline(kind)) throw new GameError("No such lifeline.", 404);
  return runs.lifeline(auth(req), req.params.id, kind);
});
app.post<{ Params: { id: string } }>("/api/runs/:id/next", async (req) => runs.next(auth(req), req.params.id));

// ---- co-op rooms ----
app.post<{ Body: { categories?: string[] } }>("/api/rooms", async (req) => {
  limit(req, "room", 30);
  const id = auth(req);
  const cats = validCategories(req.body?.categories);
  return { code: rooms.create(id, cats.length ? cats : categoryList().map((c) => c.id)) };
});

app.get<{ Params: { code: string } }>("/api/rooms/:code", async (req, reply) =>
  rooms.exists(req.params.code) ? { ok: true } : reply.status(404).send({ error: "room not found" }),
);

app.get("/api/rooms", async (req) => rooms.list(auth(req)));
app.get("/api/invites", async (req) => rooms.invitesFor(auth(req)));
app.post<{ Params: { code: string }; Body: { friendId?: string } }>("/api/rooms/:code/invite", async (req) => {
  const id = auth(req);
  limit(req, "room-invite", 100);
  const friendId = String(req.body?.friendId ?? "");
  const from = rooms.invite(req.params.code, id, friendId);
  // Not awaited: the host shouldn't wait on Apple.
  if (from) void pushTo(db, deliver, friendId, { title: "Co-op invite", body: `${from} invited you to play Mindvault`, room: req.params.code.toUpperCase() });
  return { ok: true };
});
app.delete<{ Params: { code: string } }>("/api/invites/:code", async (req) => {
  rooms.dismissInvite(auth(req), req.params.code);
  return { ok: true };
});
app.post<{ Params: { code: string } }>("/api/rooms/:code/request", async (req) => {
  const id = auth(req);
  limit(req, "join-request", 60);
  return { status: rooms.requestJoin(req.params.code, id) };
});
app.get<{ Params: { code: string } }>("/api/rooms/:code/request", async (req) => ({ status: rooms.requestStatus(req.params.code, auth(req)) }));
app.delete<{ Params: { code: string } }>("/api/rooms/:code/request", async (req) => {
  rooms.cancelRequest(req.params.code, auth(req));
  return { ok: true };
});
app.get("/api/ws", { websocket: true }, (socket) => rooms.attach(socket));

// ---- Sign in with Apple ----
const appleOn = () => {
  if (!apple) throw new GameError("Sign in with Apple isn't set up yet.", 404);
  return apple;
};
app.post("/api/apple/nonce", async (req) => {
  limit(req, "apple", 40);
  appleOn();
  return { nonce: appleNonce() };
});
app.post<{ Body: { token?: string; device?: string } }>("/api/apple/signin", async (req, reply) => {
  limit(req, "login", 20);
  const r = await appleSignIn(db, String(req.body?.token ?? ""), String(req.body?.device ?? ""), appleOn());
  if ("profile" in r) setKeyCookie(reply, r.profile.id, r.token);
  return r;
});
app.post<{ Body: { ticket?: string; name?: string; device?: string } }>("/api/apple/create", async (req) => {
  limit(req, "signup", 10);
  const name = cleanName(req.body?.name);
  if (!name) throw new GameError(badName.error);
  if (!nameAllowed(name)) throw new GameError(slurName.error);
  return appleCreate(db, String(req.body?.ticket ?? ""), name, String(req.body?.device ?? ""));
});
app.post<{ Body: { ticket?: string; name?: string; pin?: string; device?: string } }>("/api/apple/link-existing", async (req) => {
  limit(req, "login", 20);
  const name = cleanName(req.body?.name);
  const pin = cleanPin(req.body?.pin);
  if (!name || !pin) throw new GameError(badPin.error);
  return appleLinkExisting(db, String(req.body?.ticket ?? ""), name, pin, String(req.body?.device ?? ""), req.ip);
});
// Linking from a signed-in phone takes the PIN, so a borrowed phone can't attach a stranger's Apple ID.
app.post<{ Body: { token?: string; pin?: string } }>("/api/apple/link", async (req) => {
  const id = auth(req);
  limit(req, "login", 20);
  confirmPin(db, id, req.body?.pin, req.ip);
  linkApple(db, id, await verifyAppleToken(String(req.body?.token ?? ""), appleOn()));
  return getProfile(db, id);
});

// ---- the owner's report inbox ----
const owner = (req: FastifyRequest) => {
  if (!isAdmin(db, auth(req))) throw new GameError("not allowed", 403);
};
app.get("/api/admin/reports", async (req) => (owner(req), openReports(db)));
app.post<{ Params: { id: string }; Body: { action?: ReportAction } }>("/api/admin/reports/:id", async (req) => {
  owner(req);
  resolveReport(db, req.params.id, req.body?.action as ReportAction);
  return openReports(db);
});

app.post<{ Params: { id: string }; Body: { item?: string } }>("/api/admin/gift/:id", async (req) => {
  owner(req);
  giftItem(db, req.params.id, String(req.body?.item ?? ""));
  return { ok: true };
});
app.post<{ Body: { ids?: number[] } }>("/api/gifts/seen", async (req) => {
  markGiftsSeen(db, auth(req), Array.isArray(req.body?.ids) ? req.body.ids : []);
  return { ok: true };
});

// ---- safety: block, report, delete account ----
app.get("/api/blocks", async (req) => blockedList(db, auth(req)));
app.post<{ Params: { id: string } }>("/api/players/id/:id/block", async (req) => {
  const me = auth(req);
  blockPlayer(db, me, req.params.id);
  return blockedList(db, me);
});
app.delete<{ Params: { id: string } }>("/api/blocks/:id", async (req) => {
  const me = auth(req);
  unblockPlayer(db, me, req.params.id);
  return blockedList(db, me);
});
app.post<{ Params: { id: string }; Body: { reason?: string } }>("/api/players/id/:id/report", async (req) => {
  const me = auth(req);
  limit(req, "report", 20);
  reportPlayer(db, me, req.params.id, String(req.body?.reason ?? ""));
  return { ok: true };
});

// Confirmed again (PIN or Apple) so a borrowed, signed-in phone can't wipe the account.
app.post<{ Body: { pin?: string; token?: string; code?: string } }>("/api/profiles/me/delete", async (req, reply) => {
  const id = auth(req);
  limit(req, "login", 20);
  await confirmDelete(db, id, { pin: req.body?.pin, token: req.body?.token }, req.ip, apple);
  if (apple) await revokeApple(req.body?.code, apple.audience[0]).catch((e) => console.error("[apple]", (e as Error).message));
  runs.drop(id);
  rooms.drop(id);
  deleteAccount(db, id);
  clearKeyCookie(reply);
  return { ok: true };
});

// ---- quality control ----
let relearnedAt = 0;
app.post<{ Params: { id: string }; Body: { reason?: string } }>("/api/questions/:id/report", async (req) => {
  const profileId = auth(req);
  limit(req, "question-report", 60);
  const reason = String(req.body?.reason ?? "").slice(0, 200) || "unspecified";
  if (!db.prepare("SELECT 1 FROM questions WHERE id = ?").get(req.params.id)) throw new GameError("No such question.", 404);
  // One difficulty vote per player per question (a later vote replaces the earlier one).
  if (reason === "Too easy" || reason === "Too hard")
    db.prepare("DELETE FROM question_reports WHERE question_id = ? AND profile_id = ? AND reason IN ('Too easy', 'Too hard')").run(req.params.id, profileId);
  db.prepare("INSERT INTO question_reports (question_id, profile_id, reason, created_at) VALUES (?, ?, ?, ?)").run(
    req.params.id,
    profileId,
    reason,
    Date.now(),
  );
  // Re-rating reads every answer ever given, so a burst of votes only does it once a minute.
  if ((reason === "Too easy" || reason === "Too hard") && Date.now() - relearnedAt > 60_000) (relearnedAt = Date.now()), relearnDifficulty(db);
  void mailReport(req.params.id, reason); // not awaited: the player shouldn't wait on the mail server
  return { ok: true };
});

app.post<{ Params: { id: string }; Body: { stars?: number } }>("/api/questions/:id/rate", async (req, reply) => {
  const profileId = auth(req);
  const row = db.prepare("SELECT name FROM profiles WHERE id = ?").get(profileId) as { name: string } | undefined;
  if (!row || !canRate(row.name)) return reply.status(403).send({ error: "not allowed" });
  const stars = Number(req.body?.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return reply.status(400).send({ error: "stars must be 1-5" });
  if (!rateQuestion(db, req.params.id, stars)) return reply.status(404).send({ error: "no such question" });
  return { ok: true, stars };
});

// Serve the built client in production.
const dist = resolve("dist");
if (existsSync(dist)) {
  // Hashed build files never change, so cache them for good; index.html must be rechecked on every load
  // or a plain refresh after a deploy keeps running the old game.
  await app.register(fastifyStatic, {
    root: dist,
    cacheControl: false,
    setHeaders: (res, path) => {
      const forever = /[\\/]assets[\\/]/.test(path);
      // The backdrop video and icons rarely change: a day's cache spares phones a round trip on every launch.
      const day = /[\\/](media|icons)[\\/]/.test(path);
      res.header("cache-control", forever ? "public, max-age=31536000, immutable" : day ? "public, max-age=86400" : "no-cache");
    },
  });
  app.setNotFoundHandler((req, reply) =>
    req.url.startsWith("/api/") ? reply.status(404).send({ error: "not found" }) : reply.sendFile("index.html"),
  );
}

await app.listen({ port: PORT, host: HOST });
console.log(`[mindvault] api on http://${HOST}:${PORT}${existsSync(dist) ? " (serving built client)" : ""}`);
