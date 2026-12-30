import type { OpenReport, ReportAction, AnswerResult, Category, CreatedProfile, PlayerCard, PasskeyInfo, PlayerLookup, Profile, QuestionView, RecentRun, ServerConfig, StartRunResponse } from "../../shared/types.ts";
import type { CaseResult, ShopState, Slot } from "../../shared/cosmetics.ts";
import type { LifelineId, LifelineResponse } from "../../shared/lifelines.ts";
import type { JoinRequestStatus, RoomInvite, RoomListing } from "../../shared/coop.ts";
import type { MysteryDay } from "../../shared/mystery.ts";
import type { TrailAnswerResult, TrailScratchResult, TrailView } from "../../shared/trail.ts";
import type { MySubmission, QuestionDraft } from "../../shared/submissions.ts";
import type { FriendsState, VsAnswerResult, VsMatch, VsQuestion } from "../../shared/social.ts";
import type { AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON } from "@simplewebauthn/browser";
import { load, save, type Creds } from "./storage.ts";
import { SERVER, keep, kept } from "./native.ts";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Machine-readable reason, e.g. "wrong_pin". */
    readonly code?: string,
  ) {
    super(message);
  }
}

let creds: Creds | null = load<Creds | null>("creds", null);

export const hasCreds = () => creds !== null;
export const getCreds = () => creds;

function setCreds(c: CreatedProfile) {
  creds = { id: c.profile.id, token: c.token };
  save("creds", creds);
  keep("creds", JSON.stringify(creds));
}

/** In the app: bring the saved sign-in back if the web view's own storage was cleared. */
export async function loadKeptCreds() {
  const raw = creds ? null : await kept("creds");
  if (raw) {
    creds = JSON.parse(raw) as Creds;
    save("creds", creds);
  }
}

export function clearCreds() {
  creds = null;
  save("creds", null);
  keep("creds", null);
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (creds) {
    headers["x-profile-id"] = creds.id;
    headers["x-profile-token"] = creds.token;
  }
  let res: Response;
  try {
    res = await fetch(SERVER + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError("Can't reach the game server.", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? `request failed (${res.status})`, res.status, data.code);
  return data as T;
}

export const api = {
  /** Welcome screen step 1: new name, or an existing account? */
  lookupPlayer: (name: string) => req<PlayerLookup>("GET", `/api/players/${encodeURIComponent(name)}`),
  async createProfile(name: string, pin: string): Promise<Profile> {
    const r = await req<CreatedProfile>("POST", "/api/profiles", { name, pin, device: deviceLabel() });
    setCreds(r);
    return r.profile;
  },
  async login(name: string, pin: string): Promise<Profile> {
    const r = await req<CreatedProfile>("POST", "/api/login", { name, pin, device: deviceLabel() });
    setCreds(r);
    return r.profile;
  },
  passkeyRegisterOptions: () => req<PublicKeyCredentialCreationOptionsJSON>("POST", "/api/passkeys/register/options"),
  passkeyRegister: (response: RegistrationResponseJSON) => req<PasskeyInfo[]>("POST", "/api/passkeys/register", { response, device: deviceLabel() }),
  passkeyLoginOptions: () => req<{ id: string; options: PublicKeyCredentialRequestOptionsJSON }>("POST", "/api/passkeys/login/options"),
  async passkeyLogin(id: string, response: AuthenticationResponseJSON): Promise<Profile> {
    const r = await req<CreatedProfile>("POST", "/api/passkeys/login", { id, response, device: deviceLabel() });
    setCreds(r);
    return r.profile;
  },
  passkeys: () => req<PasskeyInfo[]>("GET", "/api/passkeys"),
  removePasskey: (id: string) => req<PasskeyInfo[]>("DELETE", `/api/passkeys/${encodeURIComponent(id)}`),
  openReports: () => req<OpenReport[]>("GET", "/api/admin/reports"),
  resolveReport: (id: string, action: ReportAction) => req<OpenReport[]>("POST", `/api/admin/reports/${encodeURIComponent(id)}`, { action }),
  blocks: () => req<{ id: string; name: string }[]>("GET", "/api/blocks"),
  gift: (id: string, item: string) => req<unknown>("POST", `/api/admin/gift/${encodeURIComponent(id)}`, { item }),
  giftsSeen: (ids: number[]) => req<unknown>("POST", "/api/gifts/seen", { ids }),
  block: (id: string) => req<unknown>("POST", `/api/players/id/${encodeURIComponent(id)}/block`),
  unblock: (id: string) => req<{ id: string; name: string }[]>("DELETE", `/api/blocks/${encodeURIComponent(id)}`),
  reportPlayer: (id: string, reason: string) => req<unknown>("POST", `/api/players/id/${encodeURIComponent(id)}/report`, { reason }),
  appleNonce: () => req<{ nonce: string }>("POST", "/api/apple/nonce"),
  /** A signed-in profile, or a ticket when this Apple ID isn't on an account yet. */
  async appleSignIn(token: string): Promise<{ profile: Profile } | { ticket: string }> {
    const r = await req<CreatedProfile | { ticket: string }>("POST", "/api/apple/signin", { token, device: deviceLabel() });
    if ("ticket" in r) return r;
    setCreds(r);
    return { profile: r.profile };
  },
  async appleCreate(ticket: string, name: string): Promise<Profile> {
    const r = await req<CreatedProfile>("POST", "/api/apple/create", { ticket, name, device: deviceLabel() });
    setCreds(r);
    return r.profile;
  },
  async appleLinkExisting(ticket: string, name: string, pin: string): Promise<Profile> {
    const r = await req<CreatedProfile>("POST", "/api/apple/link-existing", { ticket, name, pin, device: deviceLabel() });
    setCreds(r);
    return r.profile;
  },
  appleLink: (token: string, pin: string) => req<Profile>("POST", "/api/apple/link", { token, pin }),
  async deleteAccount(proof: { pin?: string; token?: string; code?: string }) {
    await req("POST", "/api/profiles/me/delete", proof);
    clearCreds();
    save("passkey", null);
  },
  signOutOthers: (pin: string) => req<unknown>("POST", "/api/devices/signout-others", { pin, passkey: load<string | null>("passkey", null) }),
  setPin: (pin: string, current?: string) => req<Profile>("PUT", "/api/profiles/me/pin", { pin, current }),
  pushRegister: (token: string) => req("POST", "/api/push", { token }),
  async logout() {
    // This phone stops getting invites for the account it is leaving.
    const push = await kept("push");
    if (push) await req("DELETE", "/api/push", { token: push }).catch(() => {});
    await req("POST", "/api/logout").catch(() => {});
    clearCreds();
  },
  /** Recover this browser's device key from its long-lived cookie, if localStorage was wiped. */
  async restoreSession(): Promise<boolean> {
    try {
      const c = await req<{ id: string; token: string }>("GET", "/api/session");
      creds = c;
      save("creds", c);
      keep("creds", JSON.stringify(c));
      return true;
    } catch {
      return false;
    }
  },
  me: () => req<Profile>("GET", "/api/profiles/me"),
  recentRuns: () => req<RecentRun[]>("GET", "/api/profiles/me/runs"),
  setAvatar: (image: string) => req<Profile>("PUT", "/api/profiles/me/avatar", { image }),
  removeAvatar: () => req<Profile>("DELETE", "/api/profiles/me/avatar"),
  mystery: (day?: string) => req<MysteryDay>("GET", `/api/mystery${day ? `?day=${day}` : ""}`),
  mysteryGuess: (name: string, day?: string) => req<{ day: MysteryDay; freeCases: string[] }>("POST", "/api/mystery/guess", { name, day }),
  trail: () => req<TrailView>("GET", "/api/trail"),
  trailJoin: () => req<TrailView>("POST", "/api/trail/join"),
  trailSetOut: () => req<TrailView>("POST", "/api/trail/set-out"),
  trailScratch: () => req<TrailScratchResult>("POST", "/api/trail/scratch"),
  trailTow: () => req<TrailView>("POST", "/api/trail/tow"),
  trailAnswer: (choice: number | null) => req<TrailAnswerResult>("POST", "/api/trail/answer", { choice }),
  mySubmissions: () => req<MySubmission[]>("GET", "/api/questions/mine"),
  submitQuestion: (d: QuestionDraft) => req<MySubmission[]>("POST", "/api/questions/submit", d),
  playerCard: (id: string) => req<PlayerCard>("GET", `/api/players/id/${encodeURIComponent(id)}`),
  friends: () => req<FriendsState>("GET", "/api/friends"),
  friendRequest: (name: string) => req<FriendsState>("POST", "/api/friends/request", { name }),
  friendRequestId: (id: string) => req<FriendsState>("POST", "/api/friends/request", { id }),
  friendRespond: (id: string, accept: boolean) => req<FriendsState>("POST", "/api/friends/respond", { id, accept }),
  friendRemove: (id: string) => req<FriendsState>("DELETE", `/api/friends/${encodeURIComponent(id)}`),
  vsList: () => req<VsMatch[]>("GET", "/api/vs"),
  vsGet: (id: string) => req<VsMatch>("GET", `/api/vs/${id}`),
  vsChallenge: (opponent: string, wager: number, categories: string[]) => req<VsMatch>("POST", "/api/vs", { opponent, wager, categories }),
  vsRespond: (id: string, accept: boolean) => req<VsMatch>("POST", `/api/vs/${id}/respond`, { accept }),
  vsCancel: (id: string) => req<VsMatch>("POST", `/api/vs/${id}/cancel`),
  vsNext: (id: string) => req<VsQuestion | null>("POST", `/api/vs/${id}/next`),
  vsAnswer: (id: string, choice: number | null) => req<VsAnswerResult>("POST", `/api/vs/${id}/answer`, { choice }),
  shop: () => req<ShopState>("GET", "/api/shop"),
  equip: (slot: Slot, itemId: string | null) => req<ShopState>("POST", "/api/shop/equip", { slot, itemId }),
  buyLifeline: (kind: LifelineId, qty: number) => req<ShopState>("POST", "/api/shop/lifeline", { kind, qty }),
  useLifeline: (runId: string, kind: LifelineId) => req<LifelineResponse>("POST", `/api/runs/${runId}/lifeline`, { kind }),
  openCase: (caseId: string, free = false) => req<CaseResult>("POST", "/api/shop/open", { caseId, free }),
  rename: (name: string) => req<Profile>("PATCH", "/api/profiles/me", { name }),
  categories: () => req<Category[]>("GET", "/api/categories"),
  startRun: (categories: string[]) => req<StartRunResponse>("POST", "/api/runs", { categories }),
  answer: (runId: string, choice: number | null) => req<AnswerResult>("POST", `/api/runs/${runId}/answer`, { choice }),
  next: (runId: string) => req<QuestionView>("POST", `/api/runs/${runId}/next`),
  config: () => req<ServerConfig>("GET", "/api/config"),
  createRoom: (categories: string[]) => req<{ code: string }>("POST", "/api/rooms", { categories }),
  invites: () => req<RoomInvite[]>("GET", "/api/invites"),
  inviteFriend: (code: string, friendId: string) => req<{ ok: true }>("POST", `/api/rooms/${encodeURIComponent(code)}/invite`, { friendId }),
  dismissInvite: (code: string) => req<{ ok: true }>("DELETE", `/api/invites/${encodeURIComponent(code)}`),
  openRooms: () => req<RoomListing[]>("GET", "/api/rooms"),
  requestJoin: (code: string) => req<{ status: JoinRequestStatus }>("POST", `/api/rooms/${encodeURIComponent(code)}/request`),
  joinStatus: (code: string) => req<{ status: JoinRequestStatus }>("GET", `/api/rooms/${encodeURIComponent(code)}/request`),
  cancelJoin: (code: string) => req<{ ok: true }>("DELETE", `/api/rooms/${encodeURIComponent(code)}/request`),
  roomExists: (code: string) => req<{ ok: true }>("GET", `/api/rooms/${encodeURIComponent(code)}`),
  rate: (questionId: string, stars: number) => req<{ ok: true; stars: number }>("POST", `/api/questions/${questionId}/rate`, { stars }),
  report: (questionId: string, reason: string) => req<{ ok: true }>("POST", `/api/questions/${questionId}/report`, { reason }),
};

function deviceLabel(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Windows/.test(ua)) return "Windows PC";
  if (/Mac/.test(ua)) return "Mac";
  return "device";
}

/** Base address to put in invite URLs: the public one if the server knows it. */
let base: string | null = null;
export async function shareBase(): Promise<string> {
  if (base) return base;
  const cfg = await api.config().catch(() => ({ publicUrl: null }));
  base = cfg.publicUrl ?? (SERVER || location.origin);
  return base;
}
