/*
 * Friend Room networking.
 *
 * Room: a direct browser-to-browser (WebRTC) link. PeerJS's free public service only introduces the
 * two browsers to each other; a room code is the last part of the host's address there.
 *
 * Lockstep: both browsers run the same fight and exchange only button presses. A press made on tick t
 * takes effect on tick t + delay on both sides, which hides the network trip. A tick never runs until
 * both players' buttons for it are known, so the two fights cannot drift apart.
 *
 * Everything received comes from another person's browser, so it is checked before use.
 */
const PREFIX = 'q7x2vk9d-', LETTERS = 'BCDFGHJKLMNPQRSTVWXZ', CODE_LEN = 4;
const PING_MS = 500, SILENCE_MS = 12000, CONNECT_MS = 20000;
export const PROTOCOL = 1; // raise when the fight rules or messages change, so old and new versions never play each other
export const TICK = 1 / 60;
export const BITS = { left: 1, right: 2, block: 4, jump: 8, punch: 16, kick: 32, special: 64 };

export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, CODE_LEN);
export const validCode = (s) => s.length === CODE_LEN && [...s].every((c) => LETTERS.includes(c));
const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
/* Relay servers from api/ice.mjs. Without them only direct connections work, which mobile networks often block */
async function connectionConfig() {
  try {
    const r = await fetch('/api/ice', { signal: AbortSignal.timeout(6000) }), j = await r.json();
    if (j.relay && Array.isArray(j.iceServers)) return { iceServers: [...STUN, ...j.iceServers] };
  } catch { /* no relay here, e.g. on the local dev server */ }
  return { iceServers: STUN };
}
function newCode() {
  const out = []; // rejection sampling keeps every letter equally likely
  while (out.length < CODE_LEN) { const b = crypto.getRandomValues(new Uint8Array(1))[0]; if (b < 240) out.push(LETTERS[b % 20]); }
  return out.join('');
}

/* on: { code(c), connected(), message(m), lost(reason), failed(text) } */
export class Room {
  constructor(on) { this.on = on; this.peer = this.conn = null; this.isHost = false; this.open = this.closed = false; this.code = ''; this.rtt = 0; this.lastSeen = 0; this.timers = []; }

  async load() { const [m, config] = await Promise.all([import('peerjs'), connectionConfig()]); this.config = config; return m.Peer; } // only downloaded when a room is used

  async host() {
    this.isHost = true;
    let Peer; try { Peer = await this.load(); } catch { return this.fail('Could not load the online part of the game. Check your connection and try again.'); }
    const attempt = (left) => {
      if (this.closed) return;
      const code = newCode(), peer = this.peer = new Peer(PREFIX + code, { config: this.config });
      peer.on('open', () => { if (this.closed || this.code) return; this.code = code; this.on.code(code); });
      peer.on('connection', (c) => this.incoming(c));
      peer.on('disconnected', () => { if (!this.closed && !this.conn && this.code && !peer.destroyed) setTimeout(() => { if (!this.closed && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 1500); });
      peer.on('error', (e) => {
        if (this.closed || this.open) return;
        if (e.type === 'unavailable-id' && !this.code && left) { peer.destroy(); attempt(left - 1); }
        else if (!this.code) this.fail('Could not create a room. Check your internet connection and try again.');
      });
    };
    attempt(5);
  }

  async join(code) {
    let Peer; try { Peer = await this.load(); } catch { return this.fail('Could not load the online part of the game. Check your connection and try again.'); }
    if (this.closed) return;
    this.code = code;
    const peer = this.peer = new Peer({ config: this.config });
    peer.on('open', () => { if (!this.closed && !this.conn) this.adopt(peer.connect(PREFIX + code, { serialization: 'json', reliable: false })); });
    peer.on('error', (e) => { if (!this.closed && !this.open) this.fail(e.type === 'peer-unavailable' ? 'No room found with code ' + code + '. Check the code with your friend.' : 'Could not reach the room. Check your internet connection and try again.'); });
    this.later(() => { if (!this.open) this.fail('Could not connect to your friend. One of your networks may be blocking direct connections; try another Wi-Fi or a phone hotspot.'); }, CONNECT_MS);
  }

  incoming(c) {
    if (this.conn) { c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 500); }); return; }
    this.adopt(c);
    this.later(() => { if (this.conn === c && !this.open) { c.close(); this.conn = null; } }, CONNECT_MS); // free the seat if they never arrive
  }

  adopt(c) {
    this.conn = c;
    c.on('open', () => {
      if (this.closed || this.conn !== c) return;
      this.open = true; this.lastSeen = performance.now(); this.send({ t: 'hello', v: PROTOCOL });
      const beat = setInterval(() => { if (performance.now() - this.lastSeen > SILENCE_MS) this.lose('timeout'); else this.send({ t: 'ping', s: performance.now() }); }, PING_MS);
      this.timers.push(() => clearInterval(beat));
      this.on.connected();
    });
    c.on('data', (m) => {
      if (this.closed || this.conn !== c || !m || typeof m !== 'object') return;
      this.lastSeen = performance.now();
      if (m.t === 'ping') this.send({ t: 'pong', s: m.s });
      else if (m.t === 'pong') { const r = performance.now() - m.s; if (r >= 0 && r < 5000) this.rtt = this.rtt ? this.rtt + (r - this.rtt) * 0.2 : r; }
      else if (m.t === 'full') this.fail('That room already has two players.');
      else if (m.t === 'bye') this.lose('left');
      else this.on.message(m);
    });
    c.on('close', () => { if (this.conn === c) { if (this.open) this.lose('left'); else this.conn = null; } });
    c.on('error', () => {});
  }

  later(fn, ms) { const id = setTimeout(() => { if (!this.closed) fn(); }, ms); this.timers.push(() => clearTimeout(id)); }
  send(m) { if (this.conn && this.conn.open) try { this.conn.send(m); } catch { /* the close event follows */ } }
  fail(text) { if (this.closed) return; this.close(); this.on.failed(text); }
  lose(reason) { if (this.closed) return; this.close(); this.on.lost(reason); }
  close() {
    if (this.closed) return;
    this.send({ t: 'bye' }); this.closed = true; this.timers.forEach((f) => f()); this.timers = [];
    const p = this.peer; if (p) setTimeout(() => p.destroy(), 250); // let the goodbye leave first
  }
}

/* Ticks of input delay for a round trip: half the trip, plus room for uneven arrival */
export const delayFor = (rtt) => Math.max(3, Math.min(12, Math.ceil(rtt / 2 / 1000 / TICK) + 2));

export class Lockstep {
  constructor(match, delay, send) {
    this.match = match; this.delay = delay; this.send = send; this.tick = 0; this.acc = 0; this.remoteTick = 0; this.stalled = 0; this.desync = false;
    this.local = new Array(delay).fill(0); this.remote = new Array(delay).fill(0); this.hashes = new Map(); this.theirs = new Map(); this.lastHash = null;
  }
  receive(m) {
    const { s, b, k, h } = m;
    if (!Number.isInteger(s) || s < 0 || s > this.tick + 600 || !Array.isArray(b) || b.length > 16) return;
    b.forEach((v, i) => { if (Number.isInteger(v) && this.remote[s + i] === undefined) this.remote[s + i] = v & 127; });
    if (Number.isInteger(k)) this.remoteTick = Math.max(this.remoteTick, k);
    if (Array.isArray(h) && Number.isInteger(h[0]) && h[0] <= this.tick + 600) { this.theirs.set(h[0], h[1]); this.compare(h[0]); }
  }
  compare(t) {
    if (!this.hashes.has(t) || !this.theirs.has(t)) return;
    if (this.hashes.get(t) !== this.theirs.get(t)) this.desync = true;
    this.hashes.delete(t); this.theirs.delete(t);
  }
  /* Runs as many ticks as time allows. game: { sample(), step(localBits, remoteBits), hash(), done() } */
  frame(seconds, rtt, game) {
    const ahead = this.tick - this.remoteTick - rtt / 2000 / TICK; // whoever runs ahead eases off a little
    this.acc = Math.min(this.acc + seconds * (ahead > 1.5 ? 0.96 : 1), 8 * TICK);
    while (this.acc >= TICK && !game.done()) {
      const at = this.tick + this.delay;
      if (this.local[at] === undefined) {
        this.local[at] = game.sample() & 127;
        const s = Math.max(0, at - 7); // repeat recent ticks: one late packet does not hold up the fight
        this.send({ t: 'i', m: this.match, s, b: this.local.slice(s, at + 1), k: this.tick, h: this.lastHash });
      }
      if (this.remote[this.tick] === undefined) { this.acc = TICK; this.stalled += seconds; return; }
      this.stalled = 0;
      game.step(this.local[this.tick], this.remote[this.tick]); this.tick++; this.acc -= TICK;
      if (this.tick % 30 === 0) { this.lastHash = [this.tick, game.hash()]; this.hashes.set(...this.lastHash); this.compare(this.tick); }
    }
  }
}
