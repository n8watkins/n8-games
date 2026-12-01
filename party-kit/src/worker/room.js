// One Durable Object per room: the authority. It owns a RoomCore, accepts WebSockets,
// applies inputs, ticks the game and broadcasts state. Clients never send results.
//
// A room is billed for every second it is awake, so it is awake only while a round is on.
// In the lobby and on the results screen it holds its sockets through the WebSocket
// Hibernation API and runs no timer: a message or the alarm wakes it, and it goes back to sleep.
//
// What keeps it cheap, with the same limits as the party room (lobby/server/lobby-room.js):
//   - each socket may send so many messages (limit-logic.js, SOCKET_RATE); one that floods is
//     closed (4008) and its seat given up;
//   - only a player's input that changes something keeps the room from closing as forgotten
//     (STALE_ROOM_MS); pings and ignored messages do not;
//   - a room closes four hours after it was made, whatever is going on (MAX_ROOM_LIFE_MS);
//   - every moment it is awake is counted against the room budget (AwakeMeter): the rounds, and
//     each message, socket, join and alarm that wakes it between them.
import { DurableObject } from "cloudflare:workers";
import { RoomCore, LagLine, eventsFor, fanOut } from "../core/room-core.js";
import { newSeed } from "../core/rng.js";
import { CLOSE_BAD_TOKEN, CLOSE_HELLO_EXPECTED, UnknownSockets, clientOf, closeQuietly, readHello } from "./hello-logic.js";
import { newBucket, strike, takeMessage } from "./limit-logic.js";
import { PIN_DIRECTORY_NAME } from "./pin-logic.js";
import { AwakeMeter, REPORT_EVERY_MS, fullMessage, roomBudgetState, spendRoomTime } from "./room-budget.js";

const STORAGE_KEY = "room";
const CLOSE_ROOM_CLOSED = 4000;
/** A socket that kept sending faster than SOCKET_RATE allows. The page may come back; its seat is gone. */
const CLOSE_TOO_FAST = 4008;
const MAX_MESSAGE_BYTES = 2048;
/** How often a room in use refreshes its PIN, well inside the PIN's 15 minutes (pin-logic.js, PIN_TTL_MS). */
const PIN_REFRESH_MS = 5 * 60_000;
/** Why the room closed, as each socket is told (lobby/public/farewell.js reads the same words). */
const CLOSE_REASONS = { empty: "room_closed", stale: "room_idle", expired: "room_expired" };

/**
 * Makes the room class for one game.
 * @param {import("../core/room-core.js").PartyGame} game
 */
export function createPartyRoom(game) {
  return class PartyRoom extends DurableObject {
    constructor(ctx, env) {
      super(ctx, env);
      /** @type {RoomCore | null} */
      this.core = null;
      /**
       * socket -> {ws, kept, token, role, seat, bucket, out: LagLine, in: LagLine}: the sockets
       * that have a seat (or are a screen). `kept` is the socket's attachment: who it is, and what
       * it owes the room budget (`owed`), so a sleep loses none of it.
       */
      this.sockets = new Map();
      /** The sockets that have not said whose they are yet: no seat, and nothing is sent to them. */
      this.unknown = new UnknownSockets();
      this.timer = null;
      /** The awake time and requests not yet reported to the room budget, or parked on a socket. */
      this.meter = new AwakeMeter();
      /** When the room last reported to the budget: kept on every seated socket through a sleep. */
      this.flushedAt = 0;
      /** When the room last refreshed its PIN: kept on every seated socket through a sleep, like flushedAt. */
      this.pinAt = 0;
      void ctx.blockConcurrencyWhile(async () => {
        const saved = await ctx.storage.get(STORAGE_KEY);
        const now = Date.now();
        if (saved) this.core = RoomCore.restore(game, saved, now);
        // Waking from sleep: the sockets are still open, so their owners are still here. One that
        // had not said whose it is before the sleep is still nobody's (also where there is no room).
        for (const ws of ctx.getWebSockets()) {
          const kept = ws.deserializeAttachment();
          if (kept?.unknown) this.unknown.restore(ws, kept);
          else if (kept && this.core?.connect(kept.token, now)) {
            this.sockets.set(ws, this.entryFor(ws, kept));
            this.flushedAt = Math.max(this.flushedAt, kept.flushedAt ?? 0);
            this.pinAt = Math.max(this.pinAt, kept.pinAt ?? 0);
          } else if (kept?.owed) {
            // A socket whose seat is gone: what it was carrying is owed by the room.
            this.meter.add(kept.owed.ms, kept.owed.r);
            ws.serializeAttachment({ ...kept, owed: { ms: 0, r: 0 } });
          }
        }
      });
    }

    // ------------------------------------------------------------ RPC from the Worker

    /** Creates the room. `as` is "player" (takes seat 1) or "screen" (the shared screen, no seat). */
    async create({ code, nickname, as }) {
      if (this.core) return { ok: false, error: "exists", message: "Room code already in use." };
      const now = Date.now();
      const core = new RoomCore({ game, seed: newSeed(), code, now });
      const joined = as === "screen" ? core.watch(now) : core.join(nickname, now);
      if (!joined.ok) return joined;
      this.core = core;
      const issued = await this.env.PARTY_PINS.getByName(PIN_DIRECTORY_NAME).issue(code);
      core.pin = issued ? issued.value : null;
      this.pinAt = now;
      await this.save();
      // The alarm that closes it when it is forgotten, or when its four hours are up.
      this.changed();
      this.bill(now, 2); // and the call to the PIN directory
      return { ok: true, code, pin: core.pin, token: joined.token, seat: joined.seat ?? -1, role: as === "screen" ? "screen" : "player" };
    }

    async preview() {
      if (!this.core) return null;
      const now = Date.now();
      this.bill(now);
      if (this.isOver(now)) return null;
      const v = this.core.view(now);
      return { code: v.code, game: v.game, phase: v.phase, players: v.seats.filter(Boolean).map((s) => s.name), full: v.seats.every(Boolean) };
    }

    async join({ nickname, as }) {
      const closed = { ok: false, error: "not_found", message: "This room has closed." };
      if (!this.core) return closed;
      const now = Date.now();
      // Its four hours are up and no round is on: it closes now, before the alarm comes to it.
      if (this.isOver(now)) {
        await this.destroy("expired");
        return closed;
      }
      const joined = as === "screen" ? this.core.watch(now) : this.core.join(nickname, now);
      this.bill(now);
      if (!joined.ok) return joined;
      await this.save();
      this.broadcastRoom();
      return { ok: true, code: this.core.code, pin: this.core.pin, token: joined.token, seat: joined.seat ?? -1, role: as === "screen" ? "screen" : "player" };
    }

    /** Past its four hours, between rounds: the room is closing. */
    isOver(now) {
      return !!this.core && this.core.phase !== "playing" && this.core.expired(now);
    }

    // ------------------------------------------------------------ WebSockets

    async fetch(request) {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Expected WebSocket", { status: 426 });
      const url = new URL(request.url);
      const pair = new WebSocketPair();
      const [client, server] = [pair[0], pair[1]];
      const now = Date.now();
      // A hibernatable socket, also when it is about to be refused: one accepted the standard way
      // (accept()) keeps the room from sleeping for as long as it lives.
      this.ctx.acceptWebSocket(server);
      // Simulated latency is for tests, and off unless the Worker allows it.
      const lag = this.env.PARTY_SIM_LATENCY === "on" ? Number(url.searchParams.get("lag") ?? 0) : 0;
      // The token in the address, the old form no page sends any more: closed at once as a seat
      // that is no longer ours (hello-logic.js, CLOSE_BAD_TOKEN), so an old tab stops for good.
      if (url.searchParams.has("token")) closeQuietly(server, CLOSE_BAD_TOKEN, "bad_token");
      else {
        // Nobody's socket yet: it has no seat and is sent nothing until its first message says
        // whose it is (greet). What the room knows of it, its client included, rides along on the
        // socket, since the room's memory does not survive sleep. A code that is no room is
        // answered the same way, and its hello is refused like any wrong token: opening a socket
        // does not tell anyone which codes are rooms.
        this.unknown.add(server, now, lag, clientOf(request));
      }
      // Opening it is an event the room was awake for, room or not.
      this.bill(now);
      return new Response(null, { status: 101, webSocket: client });
    }

    /** The first message on a socket: `{t: "hello", token}` seats it, and anything else closes it. */
    greet(ws, data) {
      const now = Date.now();
      const opened = this.unknown.take(ws);
      this.unknown.clear(now);
      const token = readHello(data, MAX_MESSAGE_BYTES);
      if (token === null) return void closeQuietly(ws, CLOSE_HELLO_EXPECTED, "hello_expected");
      this.seat(ws, token, opened.lag, now);
    }

    /**
     * Seats a socket whose hello named `token`, or closes it with nothing said if that names no
     * seat. Only now does the socket hear anything: the room, and the round as its seat may see it.
     * The seat's attachment replaces the waiting one, and with it the client it came from.
     */
    seat(ws, token, lag, now) {
      const who = this.core ? this.core.connect(token, now) : null;
      if (!who) return void closeQuietly(ws, CLOSE_BAD_TOKEN, "bad_token");
      const kept = { token, role: who.role, seat: who.seat, lag, owed: { ms: 0, r: 0 }, flushedAt: this.flushedAt, pinAt: this.pinAt };
      ws.serializeAttachment(kept);
      const entry = this.entryFor(ws, kept);
      this.sockets.set(ws, entry);

      this.send(entry, { t: "hello", you: { role: who.role, seat: who.seat }, room: this.core.view(now) });
      if (this.core.phase !== "lobby" && this.core.state) {
        this.send(entry, { t: "snap", s: this.core.snapshotFor(this.core.viewerOf(entry), now), now, full: true });
      }
      this.broadcastRoom();
      this.schedule();
      void this.save();
    }

    entryFor(ws, kept) {
      kept.owed ??= { ms: 0, r: 0 };
      return {
        ws,
        kept,
        token: kept.token,
        role: kept.role,
        seat: kept.seat,
        // A full bucket on every wake: a sleep is a quiet spell, and the bucket refills in two seconds.
        bucket: newBucket(Date.now()),
        out: new LagLine(kept.lag, (text) => {
          try {
            ws.send(text);
          } catch {
            // The socket is closing; its close handler updates presence.
          }
        }),
        in: new LagLine(kept.lag, (text) => this.onMessage(ws, text)),
      };
    }

    /** Every message is counted and rate-limited before anything looks inside it. */
    webSocketMessage(ws, data) {
      const started = Date.now();
      if (this.unknown.has(ws)) this.greet(ws, data);
      else {
        const entry = this.sockets.get(ws);
        if (entry) {
          // Dropped messages are billed too, so a socket that keeps flooding loses its connection.
          const readable = typeof data === "string" && data.length <= MAX_MESSAGE_BYTES;
          const verdict = readable ? takeMessage(entry.bucket, started) : strike(entry.bucket);
          if (verdict === "ok") entry.in.push(data);
          else if (verdict === "close") this.kick(ws, entry);
        }
      }
      this.bill(started, 1, "message");
    }

    webSocketClose(ws, code, reason) {
      const started = Date.now();
      try {
        ws.close(code, reason);
      } catch {
        // Already closed.
      }
      this.onGone(ws);
      this.bill(started);
    }

    webSocketError(ws) {
      const started = Date.now();
      this.onGone(ws);
      this.bill(started);
    }

    onMessage(ws, text) {
      const entry = this.sockets.get(ws);
      const core = this.core;
      if (!entry || !core) return;
      let msg;
      try {
        msg = JSON.parse(text);
      } catch {
        msg = null;
      }
      // Something no page sends: a strike of its own.
      if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
        if (strike(entry.bucket) === "close") this.kick(ws, entry);
        return;
      }
      const now = Date.now();
      const isHost = core.hostToken === entry.token;
      const seat = entry.role === "player" ? core.seats[entry.seat] : null;
      // Only a player's input that changes something shows the room is still in use (touch).
      // Pings keep the clocks in step, and messages that change nothing are not anyone playing.
      switch (msg.t) {
        case "ping":
          // Clock sync: the client learns the room's clock from c (its send time) and s (ours).
          this.send(entry, { t: "pong", c: msg.c, s: now });
          return;
        case "in":
          // Only taken during a round, when the room is not looked at for being forgotten.
          if (entry.role === "player") core.input(entry.seat, msg.d, now);
          return;
        case "ready": {
          const was = seat?.ready;
          if (entry.role === "player" && core.setReady(entry.seat, msg.v)) {
            if (was !== !!msg.v) core.touch(now);
            // Instant rematch: after a round, it starts again the moment every human is ready.
            if (core.phase === "ended" && core.canStart()) return this.startRound(entry, now);
            this.changed();
          }
          return;
        }
        case "name": {
          const was = seat?.name;
          if (entry.role === "player" && core.rename(entry.seat, msg.v)) {
            if (core.seats[entry.seat].name !== was) core.touch(now);
            this.changed();
          }
          return;
        }
        case "character": {
          const was = JSON.stringify(seat?.character ?? null);
          if (entry.role === "player" && core.setCharacter(entry.seat, msg.v)) {
            if (JSON.stringify(core.seats[entry.seat].character ?? null) !== was) core.touch(now);
            this.changed();
          }
          return;
        }
        case "addBot":
          if (isHost && core.addBot().ok) {
            core.touch(now);
            this.changed();
          }
          return;
        case "removeBot":
          if (isHost && core.removeBot(msg.seat)) {
            core.touch(now);
            this.changed();
          }
          return;
        case "start": {
          // The host starts; if the host is gone, anyone seated may.
          if (!isHost && core.hostToken && core.identify(core.hostToken) && this.isConnected(core.hostToken)) return;
          return this.startRound(entry, now);
        }
        case "leave":
          core.leave(entry.token, now);
          core.touch(now);
          this.forget(ws, entry);
          closeQuietly(ws, 1000, "left");
          this.dropToken(entry.token, "left");
          this.changed();
          return;
        default:
          return;
      }
    }

    async startRound(entry, at) {
      const core = this.core;
      // The allowance for the day or month is spent: the round in play finished, no new one starts.
      const budget = await roomBudgetState(this.env).catch(() => "open");
      if (budget !== "open") return this.send(entry, { t: "error", error: "battles_full", message: fullMessage(budget) });
      if (this.core !== core || core.phase === "playing") return;
      const now = Math.max(at, Date.now());
      const started = core.start(now);
      if (!started.ok) return this.send(entry, { t: "error", error: started.error, message: started.message });
      const room = core.view(now);
      this.broadcastViews((viewer) => ({ t: "start", room, s: core.snapshotFor(viewer, now), now }));
      this.schedule();
      void this.save();
    }

    /** A socket that floods is closed and its seat given up: dropped messages are still billed. */
    kick(ws, entry) {
      const now = Date.now();
      this.core?.leave(entry.token, now);
      this.forget(ws, entry);
      closeQuietly(ws, CLOSE_TOO_FAST, "too_fast");
      this.dropToken(entry.token, "too_fast");
      this.changed();
    }

    /**
     * After a seat is given up: every other open socket of that token is closed too. Left open, it
     * would still be taken for that seat and hear its views while a bot plays it. Closed as a seat
     * that is no longer ours (4003), with why, so its page does not come back.
     */
    dropToken(token, reason) {
      for (const [ws, entry] of [...this.sockets]) {
        if (entry.token !== token) continue;
        this.forget(ws, entry);
        closeQuietly(ws, CLOSE_BAD_TOKEN, reason);
      }
    }

    /** The room stops listening to a seated socket; what it was carrying for the budget is the room's again. */
    forget(ws, entry) {
      this.sockets.delete(ws);
      this.meter.add(entry.kept.owed.ms, entry.kept.owed.r);
      entry.kept.owed = { ms: 0, r: 0 };
    }

    isConnected(token) {
      for (const e of this.sockets.values()) if (e.token === token) return true;
      return false;
    }

    onGone(ws) {
      // A socket that never said whose it was is nobody's drop.
      this.unknown.take(ws);
      const entry = this.sockets.get(ws);
      if (!entry) return;
      this.forget(ws, entry);
      if (!this.core) return;
      if (!this.isConnected(entry.token)) this.core.disconnect(entry.token, Date.now());
      this.changed();
    }

    // ------------------------------------------------------------ the loop

    /**
     * A timer runs only while a round is on, and that is the only time the room stays awake.
     * Everything else that depends on time (the reconnect grace, closing an empty, forgotten or
     * four-hour-old room) is on the alarm.
     */
    schedule() {
      const core = this.core;
      if (!core || core.phase !== "playing") this.stopTimer();
      else if (!this.timer) {
        // Held from here: every second until the round ends is billed (AwakeMeter).
        this.meter.hold(Date.now());
        this.timer = setInterval(() => this.tick(), Math.round(1000 / (game.tickHz ?? 30)));
      }
      const wake = core?.nextWake(Date.now());
      if (wake) void this.ctx.storage.setAlarm(wake);
    }

    stopTimer() {
      if (!this.timer) return;
      clearInterval(this.timer);
      this.timer = null;
      const now = Date.now();
      this.meter.release(now);
      // A round is over: everything it cost is reported now.
      this.flush(now);
    }

    tick() {
      const core = this.core;
      if (!core) return this.stopTimer();
      const now = Date.now();
      const out = core.tick(now);
      if (out.events.length) {
        this.broadcastViews((viewer) => {
          const ev = eventsFor(out.events, viewer);
          return ev.length ? { t: "ev", ev, now } : null;
        });
      }
      if (out.snap) this.broadcastViews((viewer) => ({ t: "snap", s: core.snapshotFor(viewer, now), now }));
      if (out.ended) this.broadcast({ t: "end", room: core.view(now), result: core.result, now });
      else if (out.roomChanged) this.broadcastRoom();
      if (out.ended || out.roomChanged) {
        this.schedule();
        void this.save();
      }
      if (out.close) void this.destroy(out.close);
      else if (this.timer && now - this.flushedAt >= REPORT_EVERY_MS) this.flush(now);
    }

    async alarm() {
      const started = Date.now();
      this.unknown.clear(started);
      if (this.core) {
        this.tick();
        if (this.core) {
          const wake = this.core.nextWake(Date.now());
          if (wake) await this.ctx.storage.setAlarm(wake);
          this.schedule();
        }
      }
      this.bill(started);
    }

    // ------------------------------------------------------------ the budget

    /**
     * Counts an event the room was awake for (`kind` "message", or "request": a join, a socket
     * opening or closing, the alarm), and `requests` requests for it. What it cost is parked on a
     * seated socket, so a sleep cannot lose it and no report is spent on it; with nobody seated,
     * or a minute since the last report, it is reported now.
     */
    bill(started, requests = 1, kind = "request") {
      const now = Date.now();
      this.meter.event(started, now, kind);
      if (requests > 1) this.meter.add(0, requests - 1);
      const carrier = this.sockets.values().next().value;
      if (!carrier || now - this.flushedAt >= REPORT_EVERY_MS) return this.flush(now);
      const owed = this.meter.take(now);
      carrier.kept.owed.ms += owed.ms;
      carrier.kept.owed.r += owed.requests;
      carrier.ws.serializeAttachment(carrier.kept);
    }

    /**
     * Reports everything owed to the room budget: the room's own tally and each socket's. Runs
     * once a minute while anything happens, when a round ends and when the room closes.
     */
    flush(now) {
      const owed = this.meter.take(now);
      // The PIN lapses PIN_TTL_MS after its last refresh. A room in use reports at least once a
      // minute (its pages ping it), so it refreshes the PIN here, and a forgotten one lets it go.
      if (this.core?.pin && now - this.pinAt >= PIN_REFRESH_MS) {
        this.pinAt = now;
        owed.requests += 1;
        this.ctx.waitUntil(
          this.env.PARTY_PINS.getByName(PIN_DIRECTORY_NAME)
            .refresh(this.core.code)
            .catch(() => {
              // The directory could not be reached: the next report tries again.
              this.pinAt = 0;
            }),
        );
      }
      for (const entry of this.sockets.values()) {
        owed.ms += entry.kept.owed.ms;
        owed.requests += entry.kept.owed.r;
        entry.kept.owed = { ms: 0, r: 0 };
        entry.kept.flushedAt = now;
        entry.kept.pinAt = this.pinAt;
        entry.ws.serializeAttachment(entry.kept);
      }
      this.flushedAt = now;
      if (owed.ms <= 0 && owed.requests <= 0) return;
      // The report is itself a request to the budget object.
      this.ctx.waitUntil(
        spendRoomTime(this.env, owed.ms, owed.requests + 1).catch(() => {
          // The budget could not be reached: owed again next time.
          this.meter.add(owed.ms, owed.requests);
        }),
      );
    }

    // ------------------------------------------------------------ sending and saving

    send(entry, message) {
      entry.out.push(JSON.stringify(message));
    }

    broadcast(message) {
      const text = JSON.stringify(message);
      for (const entry of this.sockets.values()) entry.out.push(text);
    }

    /**
     * Sends a message that carries game state: `make(viewer)` builds it once for each kind of
     * viewer (a seat in the round, or the screen view), and each socket gets its own.
     */
    broadcastViews(make) {
      for (const [entry, text] of fanOut(this.sockets.values(), (e) => this.core.viewerOf(e), make)) entry.out.push(text);
    }

    broadcastRoom() {
      if (this.core) this.broadcast({ t: "room", room: this.core.view(Date.now()) });
    }

    changed() {
      this.broadcastRoom();
      this.schedule();
      const wake = this.core?.nextWake(Date.now());
      if (wake) void this.ctx.storage.setAlarm(wake);
      void this.save();
    }

    async save() {
      if (this.core) await this.ctx.storage.put(STORAGE_KEY, this.core.serialize());
    }

    /** Empty for a minute, forgotten, or four hours old: close every socket, give the PIN back, forget everything. */
    async destroy(reason = "empty") {
      const code = this.core?.code;
      this.core = null;
      this.stopTimer();
      // What the room still owes the budget, its sockets' share included, goes out before they do.
      this.flush(Date.now());
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.close(CLOSE_ROOM_CLOSED, CLOSE_REASONS[reason] ?? "room_closed");
        } catch {
          // Already closed.
        }
      }
      this.sockets.clear();
      this.unknown.forget();
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      if (code) await this.env.PARTY_PINS.getByName(PIN_DIRECTORY_NAME).release(code);
    }

    /** For tests and the health page. */
    async debug() {
      return this.core ? { view: this.core.view(Date.now()), sockets: this.sockets.size, unknown: this.unknown.size } : null;
    }
  };
}
