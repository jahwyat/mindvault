// Co-op rooms: everyone sees the same question on the same clock, and the first player to click
// locks in the answer for the whole team. Everyone sees who locked what; the server then holds a
// suspense beat and reveals it to all screens at once.
// Server-authoritative: the correct answer, the clock and the payouts never leave the server early.
import { randomInt, randomUUID } from "node:crypto";
import type { WebSocket } from "ws";
import { LADDER, LATE_GRACE_MS, ladderValue, speedBonus, suspenseMs, readTimeMs } from "../shared/ladder.ts";
import {
  CLIMB_MS,
  FINAL_INTRO_MS,
  FINAL_SUSPENSE_MS,
  MAX_PLAYERS,
  type ClientMessage,
  type RoomLock,
  type RoomReveal,
  type RoomState,
  type RoomStatus,
  type ServerMessage,
} from "../shared/coop.ts";
import type { QuestionView, RunOutcome, RunSummary } from "../shared/types.ts";
import type { DB } from "./db.ts";
import { GameError, type AnswerLog } from "./engine.ts";
import { authenticate, getProfile } from "./profiles.ts";
import { isBlocked } from "./safety.ts";
import { shuffle, type QuestionSource, type StoredQuestion } from "./questions.ts";
import { recordRun } from "./record.ts";
import { equippedFor } from "./shop.ts";
import { applyLifeline } from "./engine.ts";
import { lifelineCounts, spendLifeline } from "./lifelines.ts";
import { isLifeline, LIFELINES_PER_RUN, type LifelineId } from "../shared/lifelines.ts";
import type { JoinRequest, JoinRequestStatus, RoomInvite, RoomLifelines, RoomListing } from "../shared/coop.ts";
import { isFriend } from "./friends.ts";

const REQUEST_TTL_MS = 3 * 60_000;
import type { Equipped } from "../shared/cosmetics.ts";

const ROOM_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ";
/** Rungs cleared once the $10,000 question is done; anyone first in after that isn't paid for the run. */
const NO_PAY_AFTER = LADDER.findIndex((r) => r.prize === 10_000) + 1;
const letters = (n: number) => Array.from({ length: n }, () => ROOM_ALPHABET[randomInt(ROOM_ALPHABET.length)]).join("");
/** Phones, tabs and a reconnect or two. More than this from one player is someone making trouble. */
const MAX_SOCKETS = 4;
const EMPTY_ROOM_TTL_MS = 10 * 60_000;

interface Member {
  id: string;
  name: string;
  sockets: Set<WebSocket>;
  joinedAt: number;
  inRun: boolean;
  /** Lifelines this player has used this run (three each). */
  lifelinesUsed: number;
  cosmetics: Equipped;
  /** Questions this player answered for the team this run (feeds their accuracy stats). */
  answers: AnswerLog[];
  summary: RunSummary | null;
  /** Came in after the team had already cleared the $10,000 question: plays along, gets no payout. */
  late: boolean;
}

interface Current {
  q: StoredQuestion;
  view: QuestionView;
  correctIndex: number;
  startsAt: number;
  deadline: number;
  used: Set<LifelineId>;
  /** Who has already used their one lifeline on this question. */
  usedBy: Set<string>;
  removed: Set<number>;
  extraMs: number;
  secondChance: boolean;
  hint: string | null;
  poll: number[] | null;
  dipMissed: boolean;
  log: { kind: LifelineId; by: string }[];
}

export class Room {
  status: RoomStatus = "lobby";
  hostId: string;
  members = new Map<string, Member>();
  categories: string[];
  cleared = 0;
  runNumber = 0;
  runId = "";
  runStartedAt = 0;
  outcome: RunOutcome | null = null;
  current: Current | null = null;
  lock: RoomLock | null = null;
  reveal: RoomReveal | null = null;
  teamBonus = 0;
  /** A room nobody ever connects to must still expire. */
  emptySince: number | null = Date.now();
  /** Stands in for the code on the open-rooms list: good for asking to join, useless for walking in. */
  readonly listId = letters(12);
  private admitted = new Set<string>();
  private requests = new Map<string, JoinRequest & { at: number }>();
  /** Kicked by the host: can't come back to this room by any route. */
  private banned = new Set<string>();
  private decided = new Map<string, { status: "accepted" | "denied"; at: number }>();
  private used = new Set<string>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    readonly code: string,
    hostId: string,
    categories: string[],
    private db: DB,
    private source: QuestionSource,
  ) {
    this.hostId = hostId;
    this.categories = categories;
  }

  // ---------- membership ----------

  /** Someone in here and this player have blocked one or the other. */
  private blockedFrom = (id: string) => !this.members.has(id) && [...this.members.keys()].some((m) => isBlocked(this.db, id, m));

  /** May this player come in by the list handle (rather than the code someone gave them)? */
  letIn = (id: string) => id === this.hostId || this.members.has(id) || this.admitted.has(id);

  join(profileId: string, socket: WebSocket) {
    if (this.blockedFrom(profileId)) throw new GameError("You can't join that room.", 403);
    if (this.banned.has(profileId)) throw new GameError("The host removed you from this room.", 403);
    let m = this.members.get(profileId);
    if (!m) {
      if (this.members.size >= MAX_PLAYERS) throw new GameError(`room is full (${MAX_PLAYERS} players max)`);
      const profile = getProfile(this.db, profileId);
      if (!profile) throw new GameError("unknown profile", 401);
      m = { id: profileId, name: profile.name, cosmetics: equippedFor(this.db, profileId), sockets: new Set(), joinedAt: Date.now(), inRun: this.status !== "finished", lifelinesUsed: 0, answers: [], summary: null, late: (this.status === "question" || this.status === "locked" || this.status === "reveal") && this.cleared >= NO_PAY_AFTER };
      this.members.set(profileId, m);
    } else {
      // Rejoining (e.g. after a visit to the shop) picks up their latest name and cosmetics.
      m.cosmetics = equippedFor(this.db, profileId);
      m.name = getProfile(this.db, profileId)?.name ?? m.name;
    }
    m.sockets.add(socket);
    while (m.sockets.size > MAX_SOCKETS) {
      const [oldest] = m.sockets;
      m.sockets.delete(oldest);
      oldest.close();
    }
    this.emptySince = null;
    if (!this.connected(this.hostId)) this.hostId = profileId;
    this.broadcast();
  }

  leave(profileId: string, socket: WebSocket) {
    const m = this.members.get(profileId);
    if (!m) return;
    m.sockets.delete(socket);
    if (m.sockets.size === 0) {
      // In the lobby a disconnect means "left"; mid-run we keep them so they can reconnect.
      if (this.status === "lobby" || !m.inRun) this.members.delete(profileId);
      if (this.hostId === profileId) {
        const next = [...this.members.values()].find((x) => x.sockets.size > 0);
        if (next) this.hostId = next.id;
      }
      if (![...this.members.values()].some((x) => x.sockets.size > 0)) this.emptySince = Date.now();
    }
    this.broadcast();
  }

  // ---------- open-rooms list and join requests ----------

  listing(viewerId: string): RoomListing | null {
    const live = [...this.members.values()].filter((m) => m.sockets.size > 0);
    if (!live.length || this.blockedFrom(viewerId)) return null;
    const host = this.members.get(this.hostId) ?? live[0];
    const who = (m: Member) => ({ id: m.id, name: m.name, cosmetics: m.cosmetics });
    return {
      code: this.members.has(viewerId) ? this.code : this.listId,
      host: who(host),
      players: live.map(who),
      max: MAX_PLAYERS,
      phase: this.status === "lobby" ? "lobby" : this.status === "finished" ? "results" : "playing",
      cleared: this.cleared,
      categories: this.categories.length,
      youreIn: this.members.has(viewerId),
    };
  }

  isHost = (id: string) => id === this.hostId;
  hasMember = (id: string) => this.members.has(id);

  requestJoin(profileId: string): JoinRequestStatus {
    if (this.banned.has(profileId) || this.blockedFrom(profileId)) throw new GameError("You can't join that room.", 403);
    if (this.members.has(profileId)) return "accepted";
    if (this.members.size >= MAX_PLAYERS) throw new GameError("That room is full.");
    const profile = getProfile(this.db, profileId);
    if (!profile) throw new GameError("unknown profile", 401);
    this.decided.delete(profileId);
    if (!this.requests.has(profileId)) {
      this.requests.set(profileId, { id: profileId, name: profile.name, cosmetics: equippedFor(this.db, profileId), at: Date.now() });
      this.broadcast();
    }
    return "pending";
  }

  /** The account was deleted: take them out of this room entirely. */
  drop(profileId: string) {
    const m = this.members.get(profileId);
    this.members.delete(profileId);
    this.requests.delete(profileId);
    this.decided.delete(profileId);
    for (const s of m?.sockets ?? []) s.close();
    if (this.hostId === profileId) this.hostId = [...this.members.keys()][0] ?? "";
    if (!this.members.size) this.emptySince = Date.now();
    this.broadcast();
  }

  requestStatus(profileId: string): JoinRequestStatus {
    if (this.banned.has(profileId)) return "denied";
    if (this.members.has(profileId)) return "accepted";
    const d = this.decided.get(profileId);
    if (d) return d.status;
    return this.requests.has(profileId) ? "pending" : "gone";
  }

  cancelRequest(profileId: string) {
    if (this.requests.delete(profileId)) this.broadcast();
  }

  /** Anyone already in the room can let someone in (or not). */
  private admit(profileId: string, id: unknown, allow: unknown) {
    if (!this.members.has(profileId) || typeof id !== "string" || !this.requests.has(id)) return;
    this.requests.delete(id);
    if (allow) this.admitted.add(id);
    this.decided.set(id, { status: allow ? "accepted" : "denied", at: Date.now() });
    this.broadcast();
  }

  /** Host only: remove someone for good (they also drop off the team mid-run). */
  private kick(profileId: string, id: unknown) {
    if (profileId !== this.hostId) throw new GameError("Only the host can remove players.");
    if (typeof id !== "string" || id === profileId) return;
    const m = this.members.get(id);
    this.banned.add(id);
    this.admitted.delete(id);
    this.requests.delete(id);
    if (m) {
      const bye = JSON.stringify({ type: "error", message: "The host removed you from this room.", fatal: true } satisfies ServerMessage);
      for (const s of m.sockets) {
        if (s.readyState === s.OPEN) s.send(bye);
        s.close();
      }
      this.members.delete(id);
    }
    this.broadcast();
  }

  sweepRequests() {
    const old = Date.now() - REQUEST_TTL_MS;
    let changed = false;
    for (const [id, r] of this.requests) if (r.at < old) (this.requests.delete(id), (changed = true));
    for (const [id, d] of this.decided) if (d.at < old) this.decided.delete(id);
    if (changed) this.broadcast();
  }

  private connected(id: string) {
    return (this.members.get(id)?.sockets.size ?? 0) > 0;
  }

  private runners() {
    return [...this.members.values()].filter((m) => m.inRun);
  }

  // ---------- commands ----------

  handle(profileId: string, msg: ClientMessage) {
    const isHost = profileId === this.hostId;
    switch (msg.type) {
      case "categories":
        // Anyone in the room can change them, in the lobby and between runs (never mid-run).
        if (this.status !== "lobby" && this.status !== "finished") return;
        // An empty list is allowed while picking ("Clear" then choose); start() insists on at least one.
        if (Array.isArray(msg.categories)) this.categories = msg.categories.filter((c) => typeof c === "string").slice(0, 50);
        return this.broadcast();
      case "start":
        // The host kicks off the first run; after that anyone can hit Play again.
        if (this.status === "lobby" && !isHost) throw new GameError("the host starts the first run");
        if (this.status !== "lobby" && this.status !== "finished") return;
        return this.startRun();
      case "answer":
        return this.answer(profileId, msg.choice);
      case "next":
        if (this.status !== "reveal") return; // anyone can move on; a double-click is ignored
        return this.serve();
      case "lifeline":
        return this.useLifeline(profileId, msg.kind);
      case "admit":
        return this.admit(profileId, msg.id, msg.allow);
      case "kick":
        return this.kick(profileId, msg.id);
      case "lobby":
        if (this.status !== "finished") return;
        this.status = "lobby";
        for (const [id, m] of this.members) if (m.sockets.size === 0) this.members.delete(id);
        return this.broadcast();
    }
  }

  private startRun() {
    if (!this.categories.length) throw new GameError("pick at least one category");
    this.runNumber++;
    this.runId = randomUUID();
    this.runStartedAt = Date.now();
    this.cleared = 0;
    this.teamBonus = 0;
    this.outcome = null;
    this.used.clear();
    for (const [id, m] of this.members) {
      if (m.sockets.size === 0) {
        this.members.delete(id);
        continue;
      }
      Object.assign(m, { inRun: true, lifelinesUsed: 0, answers: [], summary: null, late: false });
    }
    this.serve();
  }

  private serve() {
    const rung = LADDER[this.cleared];
    const q = this.source.pick({
      profileIds: this.runners().map((m) => m.id),
      categories: this.categories,
      difficulty: rung.difficulty,
      exclude: this.used,
      avoidCategory: this.current?.q.categoryId,
    });
    if (!q) throw new GameError("no questions available for these categories", 409);
    this.used.add(q.id);
    for (const m of this.runners()) this.source.markSeen(m.id, q.id);
    const answers = shuffle([q.correct, ...q.incorrect]);
    const now = Date.now();
    // Lead-in before the reading time: the ladder climb after a cleared rung, then the final-question intro.
    const lead = (this.cleared > 0 ? CLIMB_MS : 0) + (this.cleared === LADDER.length - 1 ? FINAL_INTRO_MS : 0);
    const startsAt = now + lead + readTimeMs(q.text);
    const cat = this.source.category(q.categoryId);
    this.current = {
      q,
      correctIndex: answers.indexOf(q.correct),
      startsAt,
      deadline: startsAt + rung.timeLimitMs,
      view: {
        id: q.id,
        rungIndex: this.cleared,
        category: { id: cat.id, name: cat.name, icon: cat.icon, color: cat.color },
        difficulty: q.difficulty,
        text: q.text,
        answers,
        timeLimitMs: rung.timeLimitMs,
      },
      used: new Set(),
      usedBy: new Set(),
      removed: new Set(),
      extraMs: 0,
      secondChance: false,
      hint: null,
      poll: null,
      dipMissed: false,
      log: [],
    };
    this.lock = null;
    this.reveal = null;
    this.status = "question";
    this.setTimer(this.current.deadline + LATE_GRACE_MS - now, () => this.resolve());
    this.broadcast();
  }

  /** Anyone on the team can spend one of their own lifelines (one each per question); it helps everybody. */
  private useLifeline(profileId: string, kind: unknown) {
    const m = this.members.get(profileId);
    const cur = this.current;
    if (!isLifeline(kind)) throw new GameError("No such lifeline.");
    if (this.status !== "question" || !cur || !m) throw new GameError("Lifelines only work while a question is open.");
    if (!m.inRun) throw new GameError("you'll join in on the next run");
    if (Date.now() < cur.startsAt) throw new GameError("Wait for the question to open.");
    if (m.lifelinesUsed >= LIFELINES_PER_RUN) throw new GameError(`You've used all ${LIFELINES_PER_RUN} of your lifelines this run.`);
    if (cur.usedBy.has(m.id)) throw new GameError("One lifeline each per question.");
    const log = cur.log;
    const effect = applyLifeline(cur, kind, () => spendLifeline(this.db, m.id, kind), () => {
      this.serve(); // broadcasts the new question
      this.current!.log.push(...log, { kind, by: m.name });
      return this.current!.view;
    });
    m.lifelinesUsed++;
    if (kind === "skip") return this.broadcast();
    if (effect.hint) cur.hint = effect.hint;
    if (effect.poll) cur.poll = effect.poll;
    if (effect.extraMs) {
      cur.deadline += effect.extraMs;
      this.setTimer(cur.deadline + LATE_GRACE_MS - Date.now(), () => this.resolve());
    }
    cur.usedBy.add(m.id);
    cur.log.push({ kind, by: m.name });
    this.broadcast();
  }

  /** First click wins: it becomes the team's answer for everybody. */
  private answer(profileId: string, choice: unknown) {
    const m = this.members.get(profileId);
    const cur = this.current;
    if (this.status !== "question" || !cur || !m) return; // someone else already locked in
    if (!m.inRun) throw new GameError("you'll join in on the next run");
    if (typeof choice !== "number" || !Number.isInteger(choice) || choice < 0 || choice > 3 || cur.removed.has(choice)) throw new GameError("invalid answer");
    const now = Date.now();
    if (now < cur.startsAt || now > cur.deadline + LATE_GRACE_MS) return;
    this.lock = { playerId: m.id, name: m.name, cosmetics: m.cosmetics, choice, at: now - cur.startsAt };
    this.status = "locked";
    // Hold the suspense on the server so every screen reveals at the same moment.
    const final = this.cleared === LADDER.length - 1;
    this.setTimer(final ? FINAL_SUSPENSE_MS : suspenseMs(this.cleared), () => this.resolve());
    this.broadcast();
  }

  private resolve() {
    const cur = this.current;
    if ((this.status !== "question" && this.status !== "locked") || !cur) return;
    this.clearTimer();
    const lock = this.lock;
    const timedOut = !lock;
    const correct = !!lock && lock.choice === cur.correctIndex;
    // Double Dip: a wrong first guess knocks that answer out and reopens the question.
    if (lock && !correct && cur.secondChance) {
      cur.secondChance = false;
      cur.dipMissed = true;
      cur.removed.add(lock.choice);
      const final = this.cleared === LADDER.length - 1;
      cur.deadline += final ? FINAL_SUSPENSE_MS : suspenseMs(this.cleared); // give back the suspense pause
      this.lock = null;
      this.status = "question";
      this.setTimer(cur.deadline + LATE_GRACE_MS - Date.now(), () => this.resolve());
      return this.broadcast();
    }
    let bonus = { amount: 0, tier: null as RoomReveal["tier"] };
    if (correct) {
      bonus = speedBonus(this.cleared, lock.at);
      this.teamBonus += bonus.amount;
    }
    if (lock) {
      this.members.get(lock.playerId)?.answers.push({ questionId: cur.q.id, categoryId: cur.q.categoryId, correct, timedOut: false, elapsedMs: lock.at });
    }
    this.reveal = { correctIndex: cur.correctIndex, correct, timedOut, explanation: cur.q.explanation, pickedNote: lock && !correct ? this.source.note?.(cur.q.id, cur.view.answers[lock.choice]) : undefined, bonus: bonus.amount, tier: bonus.tier };
    if (correct) {
      this.cleared++;
      if (this.cleared === LADDER.length) this.finish("won");
      else this.status = "reveal";
    } else {
      this.finish(timedOut ? "timeout" : "wrong");
    }
    this.broadcast();
  }

  private finish(outcome: RunOutcome) {
    this.outcome = outcome;
    this.status = "finished";
    this.clearTimer();
    const endedAt = Date.now();
    for (const m of this.runners().filter((x) => getProfile(this.db, x.id))) {
      // Everyone on the team shares the result: same ladder money, same team speed bonus.
      m.summary = recordRun(this.db, {
        runId: `${this.runId}:${m.id}`,
        profileId: m.id,
        categories: this.categories,
        startedAt: this.runStartedAt,
        endedAt,
        outcome,
        cleared: this.cleared,
        ladderWinnings: outcome === "won" ? ladderValue(this.cleared) : 0,
        speedBonus: this.teamBonus,
        answers: m.answers,
        bestLightningStreak: 0, // lightning-streak records are a solo achievement
        mode: "coop",
        room: this.code,
        late: m.late,
      });
    }
  }

  /** Called when the room has been empty too long: settle any run in progress as a loss. */
  abandon() {
    if (this.status === "question" || this.status === "locked") this.resolve(); // may finish the run itself
    if ((this.status as RoomStatus) === "reveal") this.finish("timeout");
    this.clearTimer();
  }

  private setTimer(ms: number, fn: () => void) {
    this.clearTimer();
    this.timer = setTimeout(() => {
      try {
        fn();
      } catch (e) {
        console.error("[coop]", e);
      }
    }, Math.max(0, ms));
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  // ---------- state out ----------

  stateFor(profileId: string): RoomState {
    const me = this.members.get(profileId);
    const showQuestion = this.status !== "lobby" && this.current;
    return {
      code: this.code,
      status: this.status,
      you: profileId,
      players: [...this.members.values()]
        .sort((a, b) => a.joinedAt - b.joinedAt)
        .map((m) => ({
          id: m.id,
          name: m.name,
          connected: m.sockets.size > 0,
          host: m.id === this.hostId,
          inRun: m.inRun,
          late: m.late,
          cosmetics: m.cosmetics,
          locks: m.answers.length,
          correctLocks: m.answers.filter((a) => a.correct).length,
        })),
      categories: this.categories,
      cleared: this.cleared,
      runNumber: this.runNumber,
      question: showQuestion ? this.current!.view : null,
      startsAt: showQuestion ? this.current!.startsAt : null,
      deadline: showQuestion ? this.current!.deadline : null,
      serverNow: Date.now(),
      lock: showQuestion ? this.lock : null,
      reveal: this.status === "reveal" || this.status === "finished" ? this.reveal : null,
      outcome: this.outcome,
      teamBonus: this.teamBonus,
      summary: this.status === "finished" ? (me?.summary ?? null) : null,
      lifelines: showQuestion ? this.lifelineState(profileId) : null,
      myLifelines: lifelineCounts(this.db, profileId),
      requests: [...this.requests.values()].map(({ id, name, cosmetics }) => ({ id, name, cosmetics })),
    };
  }

  private lifelineState(profileId: string): RoomLifelines {
    const c = this.current!;
    return {
      used: [...c.used],
      mineUsed: c.usedBy.has(profileId),
      myLeft: LIFELINES_PER_RUN - (this.members.get(profileId)?.lifelinesUsed ?? 0),
      removed: [...c.removed],
      hint: c.hint,
      poll: c.poll,
      extraMs: c.extraMs,
      doubleDip: c.dipMissed ? "missed" : c.secondChance ? "armed" : null,
      log: c.log,
    };
  }

  broadcast() {
    for (const m of this.members.values()) {
      if (!m.sockets.size) continue;
      const data = JSON.stringify({ type: "state", state: this.stateFor(m.id) } satisfies ServerMessage);
      for (const s of m.sockets) if (s.readyState === s.OPEN) s.send(data);
    }
  }
}

const INVITE_TTL_MS = 15 * 60_000;

export class RoomManager {
  private rooms = new Map<string, Room>();
  /** invitee -> room code -> who asked and when */
  private invites = new Map<string, Map<string, { fromId: string; fromName: string; at: number }>>();

  constructor(
    private db: DB,
    private source: QuestionSource,
  ) {
    setInterval(() => this.sweep(), 30_000).unref();
  }

  create(hostId: string, categories: string[]): string {
    let code = "";
    do {
      code = letters(4);
    } while (this.rooms.has(code));
    this.rooms.set(code, new Room(code, hostId, categories, this.db, this.source));
    return code;
  }

  exists(code: string) {
    return !!this.find(code);
  }

  /** By room code, or by the handle from the open-rooms list. */
  private find(key: string) {
    const k = key.toUpperCase();
    return this.rooms.get(k) ?? [...this.rooms.values()].find((r) => r.listId === k);
  }

  /** The host invites a friend; it shows up on the friend's main menu. */
  invite(code: string, hostId: string, friendId: string) {
    const r = this.room(code);
    if (!r.isHost(hostId)) throw new GameError("Only the host can send invites.");
    if (!isFriend(this.db, hostId, friendId)) throw new GameError("You can only invite friends.");
    const to = this.invites.get(friendId) ?? new Map();
    // Tapping Invite again shouldn't buzz their phone again.
    const earlier = to.get(r.code);
    const fresh = !earlier || Date.now() - earlier.at > INVITE_TTL_MS;
    to.set(r.code, { fromId: hostId, fromName: getProfile(this.db, hostId)?.name ?? "A friend", at: Date.now() });
    this.invites.set(friendId, to);
    return fresh ? (getProfile(this.db, hostId)?.name ?? "A friend") : null;
  }

  invitesFor(me: string): RoomInvite[] {
    const to = this.invites.get(me);
    if (!to) return [];
    const out: RoomInvite[] = [];
    for (const [code, inv] of to) {
      const r = this.rooms.get(code);
      if (!r || Date.now() - inv.at > INVITE_TTL_MS || r.hasMember(me)) to.delete(code);
      else out.push({ code, from: inv.fromName, fromId: inv.fromId, at: inv.at, playing: r.status !== "lobby" && r.status !== "finished" });
    }
    return out;
  }

  dismissInvite(me: string, code: string) {
    this.invites.get(me)?.delete(code.toUpperCase());
  }

  drop(profileId: string) {
    this.invites.delete(profileId);
    for (const to of this.invites.values()) for (const [code, inv] of to) if (inv.fromId === profileId) to.delete(code);
    for (const r of this.rooms.values()) r.drop(profileId);
  }

  /** Rooms with someone in them, for the open-rooms list. */
  list(viewerId: string): RoomListing[] {
    const out: RoomListing[] = [];
    for (const r of this.rooms.values()) {
      const l = r.listing(viewerId);
      if (l && (l.players.length < l.max || l.youreIn)) out.push(l);
    }
    // Rooms waiting for people first, then the fullest.
    return out.sort((a, b) => Number(b.phase === "lobby") - Number(a.phase === "lobby") || b.players.length - a.players.length);
  }

  private room(code: string) {
    const r = this.find(code);
    if (!r) throw new GameError("That room has closed.", 404);
    return r;
  }
  requestJoin = (code: string, profileId: string) => this.room(code).requestJoin(profileId);
  requestStatus = (code: string, profileId: string) => this.find(code)?.requestStatus(profileId) ?? "gone";
  cancelRequest = (code: string, profileId: string) => this.find(code)?.cancelRequest(profileId);

  /** Wire up one WebSocket: the first message must be a hello with credentials and room code. */
  attach(socket: WebSocket) {
    let room: Room | null = null;
    let profileId: string | null = null;
    const send = (msg: ServerMessage) => socket.readyState === socket.OPEN && socket.send(JSON.stringify(msg));

    // No hello, no seat. And nobody honest sends dozens of messages in a few seconds.
    const hello = setTimeout(() => !room && socket.close(), 10_000);
    hello.unref();
    socket.on("close", () => clearTimeout(hello));
    let since = Date.now();
    let count = 0;

    socket.on("message", (raw) => {
      if (Date.now() - since > 10_000) (since = Date.now()), (count = 0);
      if (++count > 60) return socket.close();
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      try {
        if (!room) {
          if (msg.type !== "hello") return;
          profileId = authenticate(this.db, msg.id, msg.token);
          if (!profileId) return send({ type: "error", message: "unknown profile", fatal: true }), socket.close();
          const code = String(msg.room ?? "").toUpperCase();
          const found = this.find(code);
          if (!found) return send({ type: "error", message: `room ${code || "?"} doesn't exist (it may have closed)`, fatal: true }), socket.close();
          if (code === found.listId && !found.letIn(profileId)) return send({ type: "error", message: "Ask to join that room first.", fatal: true }), socket.close();
          found.join(profileId, socket);
          room = found;
          return;
        }
        room.handle(profileId!, msg);
      } catch (e) {
        send({ type: "error", message: e instanceof Error ? e.message : "something went wrong", fatal: !room });
        if (!room) socket.close();
      }
    });
    socket.on("close", () => {
      if (room && profileId) room.leave(profileId, socket);
    });
    // Keep NAT/proxies from dropping idle connections.
    const ping = setInterval(() => socket.readyState === socket.OPEN && socket.ping(), 25_000);
    socket.on("close", () => clearInterval(ping));
  }

  private sweep() {
    for (const r of this.rooms.values()) r.sweepRequests();
    const now = Date.now();
    for (const [code, room] of this.rooms) {
      if (room.emptySince !== null && now - room.emptySince > EMPTY_ROOM_TTL_MS) {
        room.abandon();
        this.rooms.delete(code);
      }
    }
  }
}
