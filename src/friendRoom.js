/*
 * Friend Room: the lobby screens and the online match session.
 * The host plays on the left and picks a fighter; the friend plays the other one.
 *
 * game: { start(hostFighter, isHost), step(leftBits, rightBits), hash(), done(), readInput(), quit(), emote(id), names }
 */
import { Room, Lockstep, PROTOCOL, delayFor, cleanCode, validCode } from './net.js';

export function createFriendRoom(game) {
  const $ = (id) => document.getElementById(id);
  let room = null, sync = null, match = 0, pick = 'susu', pickSeq = 0, ready = false, early = [], queued = 0, voted = false, theyVoted = false;
  const api = {
    get active() { return !!sync; },          // an online match (or its victory screen) is on
    get visible() { return !$('room').classList.contains('hidden'); },
    get room() { return room; }, get sync() { return sync; },
    open, leave, press(bit) { queued |= bit; },
    frame(seconds) {
      if (!sync || game.done()) { $('netMsg').classList.remove('show'); return; }
      sync.frame(seconds, room.rtt, loop);
      if (!sync) return;
      $('netMsg').classList.toggle('show', sync.stalled > 0.35);
      if (sync.desync) { const r = room; end(); r.close(); show('home', 'The two games fell out of step, so the match was stopped. Please make a new room.'); }
    },
    sendEmote(id) { room && room.send({ t: 'emote', id }); },
    rematch() { if (!sync || voted) return; voted = true; room.send({ t: 'again', m: match }); votes(); },
  };
  const loop = {
    sample() { const b = game.readInput() | queued; queued = 0; return b; },
    step(mine, theirs) { if (room.isHost) game.step(mine, theirs); else game.step(theirs, mine); },
    hash: game.hash, done: game.done,
  };

  /* ---------- Screens ---------- */
  function show(view, text) {
    $('menu').classList.add('hidden'); $('room').classList.remove('hidden');
    ['home', 'wait', 'lobby'].forEach((v) => { $('room-' + v).hidden = v !== view; });
    $('roomMsg').textContent = text || ''; $('roomCreate').disabled = $('roomJoin').disabled = false;
  }
  function open(code) { show('home'); if (code) { $('roomCode').value = cleanCode(code); $('roomJoin').focus(); } }
  function busy(text) { $('roomMsg').textContent = text; $('roomCreate').disabled = $('roomJoin').disabled = true; }
  function lobby() {
    show('lobby'); const host = room.isHost, mine = host ? pick : other(pick);
    ['susu', 'yogi'].forEach((id) => { const b = $('room-' + id); b.disabled = !host; b.classList.toggle('sel', id === mine); b.querySelector('.who').textContent = id === mine ? 'YOU' : 'FRIEND'; });
    $('roomStart').hidden = !host; $('roomStart').disabled = !ready;
    $('roomMsg').textContent = !ready ? 'Connecting…' : host ? 'Your friend is here. Pick your fighter and start.' : 'Connected. Waiting for your friend to start the fight.';
  }
  const other = (id) => (id === 'susu' ? 'yogi' : 'susu');

  /* ---------- Connection ---------- */
  function begin() {
    if (room) room.close();
    ready = false; match = 0; early = []; pickSeq = 0;
    const r = room = new Room({
      code(c) {
        if (room !== r) return;
        show('wait'); $('roomBig').textContent = c;
        const u = new URL(location.href); u.search = '?room=' + c; u.hash = ''; $('roomLink').value = u.href;
        $('roomLocal').hidden = !/^(localhost|127\.|\[::1\])/.test(location.hostname);
      },
      connected() { if (room === r) lobby(); },
      message(m) { if (room === r) receive(m); },
      failed(text) { if (room === r) { end(); room = null; show('home', text); } },
      lost(why) { if (room === r) { end(); room = null; show('home', why === 'left' ? 'Your friend left the room.' : 'The connection to your friend was lost.'); } },
    });
    return r;
  }
  function receive(m) {
    if (m.t === 'hello') {
      if (m.v !== PROTOCOL) { const r = room; r.close(); room = null; show('home', 'You and your friend have different versions of the game. Both refresh the page and try again.'); return; }
      ready = true; if (room.isHost) room.send({ t: 'pick', c: pick, n: ++pickSeq }); if (!sync) lobby();
    } else if (m.t === 'pick' && !room.isHost) {
      if ((m.c === 'susu' || m.c === 'yogi') && m.n > pickSeq) { pickSeq = m.n; pick = m.c; if (!sync) lobby(); }
    } else if (m.t === 'start' && !room.isHost) {
      if (m.m === match + 1 && (m.c === 'susu' || m.c === 'yogi') && Number.isInteger(m.d) && m.d >= 1 && m.d <= 20) start(m.m, m.d, m.c);
    } else if (m.t === 'i') {
      if (sync && m.m === match) sync.receive(m); else if (m.m === match + 1 && early.length < 600) early.push(m); // can overtake the start message
    } else if (m.t === 'emote') { if (sync && typeof m.id === 'string') game.emote(m.id); }
    else if (m.t === 'again') { if (sync && m.m === match) { theyVoted = true; votes(); } }
  }
  function hostStart() { const d = delayFor(room.rtt); room.send({ t: 'start', m: match + 1, d, c: pick }); start(match + 1, d, pick); }
  function start(n, delay, hostFighter) {
    match = n; pick = hostFighter; queued = 0; voted = theyVoted = false;
    sync = new Lockstep(n, delay, (m) => room.send(m));
    early.forEach((m) => { if (m.m === n) sync.receive(m); }); early = [];
    $('room').classList.add('hidden'); votes(); game.start(hostFighter, room.isHost);
  }
  function votes() {
    $('rematchBtn').textContent = voted ? 'WAITING…' : 'REMATCH'; $('rematchBtn').disabled = voted;
    $('victoryNote').textContent = voted ? 'Waiting for your friend to accept' : theyVoted ? 'Your friend wants a rematch!' : '';
    if (voted && theyVoted && room.isHost) hostStart();
  }
  function end() { // back out of a match, if there is one
    $('netMsg').classList.remove('show'); $('rematchBtn').textContent = 'REMATCH'; $('rematchBtn').disabled = false; $('victoryNote').textContent = '';
    if (sync) { sync = null; game.quit(); }
  }
  function leave() { const r = room; room = null; end(); if (r) r.close(); $('room').classList.add('hidden'); $('menu').classList.remove('hidden'); }

  /* ---------- Buttons ---------- */
  function join() {
    const c = cleanCode($('roomCode').value); $('roomCode').value = c;
    if (!validCode(c)) { $('roomMsg').textContent = c.length < 4 ? 'Enter the 4 letters your friend sent you.' : 'That code is not right. Codes never use A, E, I, O, U or Y.'; return; }
    busy('Joining room ' + c + '…'); begin().join(c);
  }
  $('modeFriend').addEventListener('click', () => open());
  $('modeFriend').disabled = false;
  $('roomCreate').addEventListener('click', () => { busy('Creating a room…'); begin().host(); });
  $('roomJoin').addEventListener('click', join);
  $('roomCode').addEventListener('input', (e) => { const c = cleanCode(e.target.value); if (c !== e.target.value) e.target.value = c; });
  $('roomCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
  $('roomBack').addEventListener('click', leave);
  $('roomStart').addEventListener('click', () => { if (room && room.isHost && ready) hostStart(); });
  ['susu', 'yogi'].forEach((id) => $('room-' + id).addEventListener('click', () => { if (room && room.isHost) { pick = id; room.send({ t: 'pick', c: id, n: ++pickSeq }); lobby(); } }));
  $('roomCopy').addEventListener('click', async () => {
    const f = $('roomLink'); let ok = false;
    try { await navigator.clipboard.writeText(f.value); ok = true; } catch { f.select(); try { ok = document.execCommand('copy'); } catch { /* the link stays selected */ } }
    $('roomCopy').textContent = ok ? 'COPIED' : 'SELECTED'; setTimeout(() => { $('roomCopy').textContent = 'COPY LINK'; }, 1600);
  });
  window.addEventListener('pagehide', () => { if (room) room.close(); });

  const invited = cleanCode(new URLSearchParams(location.search).get('room'));
  if (invited) { history.replaceState(null, '', location.pathname); open(invited); }
  return api;
}
