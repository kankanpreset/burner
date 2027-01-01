// BURNER: a song-making party game. No dependencies: run it with `node server.js`.
// Rooms live in memory and are mirrored to data/<code>/room.json, so a restart mid-game is survivable.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC = path.join(__dirname, 'public');
const MAX_AUDIO = 60e6, MAX_COVER = 8e6, MAX_PLAYERS = 16, MAX_ROOMS = 200;
const ROOM_LIFE = 8 * 3600e3;          // untouched rooms and their songs are deleted after this
const MAX_STORAGE = (+process.env.MAX_STORAGE_MB || 3000) * 1e6;   // all songs in all rooms together
const ROOMS_PER_HOUR = 12;             // new rooms from one internet address
const LANDING = 120e3;                 // an upload that began before the deadline gets this long to finish
// the dye colours real blank discs come in
const COLORS = ['#a8bdf0', '#a9dcd6', '#efb3cf', '#ecd9a0', '#c8b4ec', '#bfe0a8', '#93cfe8', '#f2bfae', '#dfe3ea', '#a5dcb4', '#e6c3ee', '#b9c4d4', '#f3dfa8', '#8fb8c9', '#d6b8c8', '#b4e0f0'];

fs.mkdirSync(DATA, { recursive: true });
const ARTISTS = fs.readFileSync(path.join(__dirname, 'artists.txt'), 'utf8').split(/\r?\n/)
  .map(l => l.trim()).filter(l => l && !l.startsWith('#'))
  .map(l => { const [name, lane] = l.split('|').map(s => s.trim()); return { name, lane: lane || 'Wildcard' }; });
const THEMES = ['Disc', 'Blood', 'Slime', 'Cobalt', 'Loosies'];
const LANES = [...new Set(ARTISTS.map(a => a.lane))];

const rooms = new Map();
const id = n => crypto.randomBytes(n).toString('hex');
const pick = list => list[crypto.randomInt(list.length)];
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u202a-\u202e]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
class Oops extends Error { constructor(m, status = 400) { super(m); this.status = status; } }

// Rooms ---------------------------------------------------------------------
function save(room) {
  room.v++; room.touched = Date.now();
  const file = path.join(DATA, room.code, 'room.json');
  try { fs.writeFileSync(file + '.tmp', JSON.stringify(room)); fs.renameSync(file + '.tmp', file); } catch (e) { console.error('save failed', e.message); }
}
function newRoom() {
  if (rooms.size >= MAX_ROOMS) throw new Oops('The server is full. Try again later.', 503);
  let code; do code = Array.from({ length: 4 }, () => pick([...'BCDFGHJKLMNPQRSTVWXZ'])).join(''); while (rooms.has(code));
  const room = { code, hostKey: id(16), phase: 'lobby', theme: 'Disc', minutes: 35, rerolls: 1, lanes: LANES.slice(), players: [], order: [], idx: 0, votes: {}, revealed: false, play: { on: false, pos: 0, at: 0 }, endsAt: 0, used: [], round: 0, v: 0 };
  fs.mkdirSync(path.join(DATA, code), { recursive: true });
  rooms.set(code, room); save(room); return room;
}
function addPlayer(room, name) {
  const p = { id: id(5), token: id(16), name, color: COLORS.find(c => !room.players.some(x => x.color === c)), artist: null, song: null, seen: Date.now() };
  room.players.push(p); save(room); return p;
}
// The wheel: players spin one at a time and every screen draws the same spin from the same numbers.
const WEDGES = 20, SHOW = 3200, NUDGE = 12e3;
function spin(room) {
  const w = room.wheel, player = room.players.find(p => p.id === w.queue[0]); if (!player) { w.queue.shift(); return; }
  deal(room, player); w.queue.shift();
  const names = [player.artist.name], pool = ARTISTS.filter(a => room.lanes.includes(a.lane));
  while (names.length < Math.min(WEDGES, pool.length)) { const n = pick(pool).name; if (!names.includes(n)) names.push(n); }
  const win = crypto.randomInt(names.length); [names[0], names[win]] = [names[win], names[0]];
  w.cur = { pid: player.id, names, win, at: Date.now() + 250, dur: room.players.length > 8 ? 5500 : 8000, lean: Math.random() * .7 - .35 };
}
const landed = w => !w.cur || Date.now() >= w.cur.at + w.cur.dur;
const clear = w => !w.cur || Date.now() >= w.cur.at + w.cur.dur + SHOW;   // ready for the next spin

function deal(room, player) {
  const taken = new Set([...room.used, ...room.players.map(p => p.artist?.name)]);
  const lane = ARTISTS.filter(a => room.lanes.includes(a.lane));
  const free = lane.filter(a => !taken.has(a.name));
  player.artist = pick(free.length ? free : lane);
  room.used.push(player.artist.name);
}
function dropSong(room, p) {
  if (!p.song) return;
  for (const f of [p.song.audio, p.song.cover]) if (f) fs.rm(path.join(DATA, room.code, f), () => {});
  p.song = null;
}
function startRound(room) {
  for (const p of room.players) { dropSong(room, p); p.holdUntil = 0; p.rerolls = room.rerolls; p.artist = null; }
  room.wheel = { queue: room.players.map(p => p.id), cur: null, since: Date.now() };
  Object.assign(room, { phase: 'wheel', endsAt: 0, round: room.round + 1, votes: {}, order: [], idx: 0, revealed: false });
}
function startListening(room) {
  const list = room.players.filter(p => p.song).map(p => p.id);
  for (let i = list.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [list[i], list[j]] = [list[j], list[i]]; }
  Object.assign(room, { phase: list.length ? 'listening' : 'results', order: list, idx: 0, revealed: false, play: { on: false, pos: 0, at: 0 } });
}
const avg = l => l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0;
function scores(room) {
  return room.order.map(pid => {
    const v = Object.values(room.votes[pid] || {});
    const hard = avg(v.filter(x => x.hard).map(x => x.hard)), fit = avg(v.filter(x => x.fit).map(x => x.fit));
    return { id: pid, hard: +hard.toFixed(2), fit: +fit.toFixed(2), total: Math.round((hard + fit) * 10), votes: v.length };
  }).sort((a, b) => b.total - a.total || b.hard - a.hard);
}

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.phase === 'wheel' && room.wheel.queue.length && clear(room.wheel)) {   // nobody tapped: spin for them
      const from = Math.max(room.wheel.since, room.wheel.cur ? room.wheel.cur.at + room.wheel.cur.dur + SHOW : 0);
      if (now - from > NUDGE) { spin(room); save(room); }
    }
    if (room.phase === 'making' && now >= room.endsAt && !room.players.some(p => p.holdUntil > now)) { startListening(room); save(room); }
    if (now - room.touched > ROOM_LIFE) { rooms.delete(room.code); fs.rm(path.join(DATA, room.code), { recursive: true, force: true }, () => {}); }
  }
}, 500);

// Pick up any rooms that were running before a restart.
for (const code of fs.readdirSync(DATA)) try {
  const room = JSON.parse(fs.readFileSync(path.join(DATA, code, 'room.json'), 'utf8'));
  if (room.code === code) rooms.set(code, room);
} catch { /* not a room */ }

// What each screen is allowed to know ----------------------------------------
function view(room, me, isHost) {
  const now = Date.now(), making = room.phase === 'making', done = room.phase === 'results';
  const hidden = p => room.phase === 'wheel' && room.wheel.cur?.pid === p.id && !landed(room.wheel);   // no spoilers mid-spin
  const song = p => p.song && { title: p.song.title, cover: p.song.cover, audio: p.song.audio, artist: p.artist };
  const out = {
    code: room.code, theme: room.theme, phase: room.phase, v: room.v, now, minutes: room.minutes, rerolls: room.rerolls, lanes: room.lanes, round: room.round,
    endsAt: room.endsAt, landing: making && now >= room.endsAt,
    players: room.players.map(p => ({ id: p.id, name: p.name, color: p.color, here: now - (p.seen || 0) < 8000, done: !!p.song, busy: p.holdUntil > now, artist: hidden(p) ? null : p.artist })),
  };
  if (room.phase === 'wheel') { const w = room.wheel; out.wheel = { cur: w.cur, turn: clear(w) ? w.queue[0] || null : null, left: w.queue.length, ready: !w.queue.length && landed(w) }; }
  if (isHost) out.host = true;
  if (me) out.me = { id: me.id, name: me.name, color: me.color, artist: hidden(me) ? null : me.artist, rerolls: me.rerolls, queued: room.phase === 'wheel' && room.wheel.queue.includes(me.id), song: me.song && { title: me.song.title, cover: me.song.cover, audio: me.song.audio } };
  if (room.phase === 'listening') {
    const pid = room.order[room.idx], p = room.players.find(x => x.id === pid), votes = room.votes[pid] || {};
    out.track = { n: room.idx + 1, of: room.order.length, key: pid, ...song(p), by: { name: p.name, color: p.color }, play: room.play, revealed: room.revealed, voted: Object.keys(votes).filter(k => votes[k].hard && votes[k].fit) };
    if (me) { out.track.mine = me.id === pid; out.track.vote = votes[me.id] || {}; }
    if (room.revealed) out.track.score = scores(room).find(s => s.id === pid);
  }
  if (done) out.results = scores(room).map(s => { const p = room.players.find(x => x.id === s.id); return { ...s, name: p.name, color: p.color, ...song(p) }; });
  return out;
}

// Commands --------------------------------------------------------------------
const hostCmds = {
  settings(room, b) {
    if (room.phase !== 'lobby') return;
    if (THEMES.includes(b.theme)) room.theme = b.theme;
    if (b.minutes) room.minutes = Math.min(120, Math.max(1, Math.round(+b.minutes) || 35));
    if (b.rerolls !== undefined) room.rerolls = Math.min(5, Math.max(0, Math.round(+b.rerolls) || 0));
    if (Array.isArray(b.lanes)) { const l = LANES.filter(x => b.lanes.includes(x)); if (l.length) room.lanes = l; }
  },
  start(room) { if (room.phase !== 'lobby') return; if (room.players.length < 2) throw new Oops('You need at least two players.'); startRound(room); },
  spin(room) { if (room.phase === 'wheel' && room.wheel.queue.length && clear(room.wheel)) spin(room); },
  go(room) {
    if (room.phase !== 'wheel') return;
    if (room.wheel.queue.length || !landed(room.wheel)) throw new Oops('Everybody needs an artist first.');
    Object.assign(room, { phase: 'making', endsAt: Date.now() + room.minutes * 60e3 });
  },
  addTime(room, b) { if (room.phase === 'making') room.endsAt = Math.max(Date.now(), room.endsAt) + Math.min(30, Math.max(1, +b.minutes || 5)) * 60e3; },
  endEarly(room) { if (room.phase === 'making') { room.endsAt = Date.now(); if (!room.players.some(p => p.holdUntil > Date.now())) startListening(room); } },
  play(room, b) { if (room.phase === 'listening') room.play = { on: !!b.on, pos: Math.max(0, +b.pos || 0), at: Date.now() }; },
  reveal(room) { if (room.phase === 'listening') room.revealed = true; },
  next(room) {
    if (room.phase !== 'listening') return;
    if (!room.revealed) { room.revealed = true; return; }
    room.revealed = false; room.play = { on: false, pos: 0, at: 0 };
    if (++room.idx >= room.order.length) room.phase = 'results';
  },
  again(room) { if (room.phase === 'results') { for (const p of room.players) { dropSong(room, p); p.artist = null; } room.phase = 'lobby'; room.order = []; } },
  kick(room, b) {
    const p = room.players.find(x => x.id === b.id); if (!p || room.phase === 'listening' || room.phase === 'results') return;
    dropSong(room, p); room.players = room.players.filter(x => x !== p);
    if (room.wheel) room.wheel.queue = room.wheel.queue.filter(x => x !== p.id);
  },
};
const playerCmds = {
  spin(room, b, me) { if (room.phase === 'wheel' && room.wheel.queue[0] === me.id && clear(room.wheel)) spin(room); },
  respin(room, b, me) {
    if (room.phase !== 'wheel' || !me.artist || room.wheel.queue.includes(me.id) || (room.wheel.cur?.pid === me.id && !landed(room.wheel))) return;
    if (me.rerolls < 1) throw new Oops('No re-spins left.');
    me.rerolls--; if (!room.wheel.queue.length) room.wheel.since = Date.now(); room.wheel.queue.push(me.id);
  },
  // Call before uploading: the deadline then waits for this player.
  hold(room, b, me) {
    if (room.phase !== 'making' || Date.now() >= room.endsAt) throw new Oops('Time is up. Uploads are closed.', 409);
    me.holdUntil = Date.now() + LANDING;
  },
  release(room, b, me) { me.holdUntil = 0; },
  submit(room, b, me) {
    const now = Date.now();
    if (room.phase !== 'making' || (now >= room.endsAt && me.holdUntil < now)) throw new Oops('Time is up. Uploads are closed.', 409);
    const title = clean(b.title, 60); if (!title) throw new Oops('Give your song a title.');
    const mine = f => typeof f === 'string' && /^[\w.-]+$/.test(f) && f.startsWith(me.id + '-') && fs.existsSync(path.join(DATA, room.code, f)) ? f : null;
    const audio = mine(b.audio) || me.song?.audio, cover = b.cover === null ? null : mine(b.cover) || me.song?.cover || null;
    if (!audio) throw new Oops('Pick your song file.');
    const old = me.song; me.song = { title, audio, cover }; me.holdUntil = 0;
    if (old) for (const f of [old.audio, old.cover]) if (f && f !== audio && f !== cover) fs.rm(path.join(DATA, room.code, f), () => {});
  },
  vote(room, b, me) {
    if (room.phase !== 'listening' || room.revealed) throw new Oops('Voting is closed for this one.');
    const pid = room.order[room.idx]; if (pid === me.id || b.key !== pid) return;
    const n = Math.round(+b.value); if (!['hard', 'fit'].includes(b.kind) || !(n >= 1 && n <= 5)) return;
    ((room.votes[pid] ||= {})[me.id] ||= {})[b.kind] = n;
  },
};

// Public-site limits: one person can't fill the disk or open endless rooms.
let stored = 0;
function measure() {
  let sum = 0;
  for (const code of rooms.keys()) try { for (const f of fs.readdirSync(path.join(DATA, code))) sum += fs.statSync(path.join(DATA, code, f)).size; } catch { /* just deleted */ }
  stored = sum;
}
measure(); setInterval(measure, 10e3);
const opened = new Map();
function mayOpen(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim(), hour = Date.now() - 3600e3;
  const list = (opened.get(ip) || []).filter(t => t > hour); if (opened.size > 5000) opened.clear();
  if (list.length >= ROOMS_PER_HOUR) throw new Oops('Too many new rooms from here. Try again in a while.', 429);
  list.push(Date.now()); opened.set(ip, list);
}

// Files -------------------------------------------------------------------------
const TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac', webm: 'audio/webm', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
function sniff(b) { // trust the bytes, never the file name
  const s = b.toString('latin1', 0, 12);
  if (s.startsWith('ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'mp3';
  if (s.startsWith('RIFF')) return s.slice(8) === 'WAVE' ? 'wav' : s.slice(8) === 'WEBP' ? 'webp' : null;
  if (s.slice(4, 8) === 'ftyp') return 'm4a';
  if (s.startsWith('OggS')) return 'ogg';
  if (s.startsWith('fLaC')) return 'flac';
  if (b.readUInt32BE(0) === 0x1a45dfa3) return 'webm';
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
  if (s.startsWith('\x89PNG')) return 'png';
  if (s.startsWith('GIF8')) return 'gif';
  return null;
}
function upload(req, room, me, kind) {
  return new Promise((resolve, reject) => {
    const max = kind === 'cover' ? MAX_COVER : MAX_AUDIO, tmp = path.join(DATA, room.code, `${me.id}-${id(6)}.part`);
    if (+req.headers['content-length'] > max) return reject(new Oops(`That file is over ${max / 1e6} MB.`, 413));
    if (stored > MAX_STORAGE) return reject(new Oops('The server is out of space right now. Try a smaller MP3 in a few minutes.', 507));
    const out = fs.createWriteStream(tmp); let size = 0, head = Buffer.alloc(0), dead = false;
    const fail = e => { if (dead) return; dead = true; out.destroy(); fs.rm(tmp, () => {}); reject(e); };
    req.on('data', c => {
      if (dead) return;
      size += c.length; stored += c.length; if (head.length < 16) head = Buffer.concat([head, c.subarray(0, 16)]);
      if (size > max) return fail(new Oops(`That file is over ${max / 1e6} MB.`, 413));
      me.holdUntil = Math.max(me.holdUntil || 0, Math.min(Date.now() + 20e3, room.endsAt + LANDING));
      if (!out.write(c)) { req.pause(); out.once('drain', () => req.resume()); }
    });
    req.on('aborted', () => fail(new Oops('The upload was cut off.')));
    req.on('error', fail); out.on('error', () => fail(new Oops('The server could not store that file.', 500)));
    req.on('end', () => { if (!dead) out.end(() => {
      const ext = head.length >= 12 ? sniff(head) : null, image = ext && TYPES[ext].startsWith('image');
      if (!ext || image !== (kind === 'cover')) return fail(new Oops(kind === 'cover' ? 'Covers need to be JPG, PNG, WebP or GIF.' : 'Songs need to be MP3, WAV, M4A, OGG or FLAC.', 415));
      const name = path.basename(tmp).replace('.part', '.' + ext);
      fs.renameSync(tmp, path.join(DATA, room.code, name)); dead = true; resolve(name);
    }); });
  });
}
function sendFile(req, res, file, type, extra = {}) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, { error: 'Not found' });
    const h = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff', ...extra };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''); let a = 0, z = st.size - 1, code = 200;
    if (m && (m[1] || m[2])) {
      if (m[1]) { a = +m[1]; if (m[2]) z = Math.min(z, +m[2]); } else a = Math.max(0, st.size - +m[2]);
      if (a > z) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      code = 206; h['Content-Range'] = `bytes ${a}-${z}/${st.size}`;
    }
    h['Content-Length'] = z - a + 1; res.writeHead(code, h);
    if (req.method === 'HEAD' || !st.size) return res.end();
    fs.createReadStream(file, { start: a, end: z }).on('error', () => res.destroy()).pipe(res);
  });
}

// All songs in one .zip (stored, since audio is already compressed) ----------------
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
const safe = s => s.replace(/[^\p{L}\p{N} ._()-]/gu, '').trim() || 'untitled';
async function zip(res, room) {
  res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="burner-${room.code}.zip"` });
  const central = []; let at = 0, n = 0;
  for (const pid of room.order) {
    const p = room.players.find(x => x.id === pid); if (!p?.song) continue; n++;
    const base = `${String(n).padStart(2, '0')} ${safe(p.name)} - ${safe(p.song.title)} (${safe(p.artist.name)} style)`;
    for (const f of [p.song.audio, p.song.cover]) {
      if (!f) continue;
      const data = await fs.promises.readFile(path.join(DATA, room.code, f)), name = Buffer.from(base + path.extname(f));
      const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(0x5c21, 12);
      h.writeUInt32LE(crc(data), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(name.length, 26);
      const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50); c.writeUInt16LE(20, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE(at, 42);
      central.push(c, name); at += 30 + name.length + data.length;
      for (const part of [h, name, data]) if (!res.write(part)) await new Promise(r => { res.once('drain', r); res.once('close', r); });
    }
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  res.end(Buffer.concat([dir, end]));
}

// HTTP ------------------------------------------------------------------------------
function send(res, code, body) { if (res.headersSent) return res.destroy(); res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(body)); }
function readJson(req) {
  return new Promise((resolve, reject) => { let s = ''; req.on('data', c => { s += c; if (s.length > 2e4) { reject(new Oops('Too big', 413)); req.destroy(); } }); req.on('end', () => { try { resolve(JSON.parse(s || '{}')); } catch { reject(new Oops('Bad request')); } }); req.on('error', reject); });
}
const STATIC = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x'), q = url.searchParams, route = url.pathname;
    const enter = b => {
      const room = rooms.get(String(b.code || '').toUpperCase()); if (!room) throw new Oops("There's no game with that code.", 404);
      return { room, isHost: same(b.key, room.hostKey), me: room.players.find(p => same(b.key, p.token) || same(b.mkey, p.token)) };
    };
    const auth = { code: q.get('code'), key: req.headers['x-key'] || q.get('key'), mkey: req.headers['x-me'] };

    if (route === '/api/new' && req.method === 'POST') { mayOpen(req); const b = await readJson(req), name = clean(b.name, 16), r = newRoom(), p = name && addPlayer(r, name); return send(res, 200, { code: r.code, key: r.hostKey, ...(p && { me: p.token }) }); }
    if (route === '/healthz') return send(res, 200, { ok: true, rooms: rooms.size });
    if (route === '/api/info') return send(res, 200, { lanes: LANES.map(n => ({ name: n, count: ARTISTS.filter(a => a.lane === n).length })), names: ARTISTS.map(a => a.name) });
    if (route === '/api/join' && req.method === 'POST') {
      const b = await readJson(req), { room } = enter(b), name = clean(b.name, 16); if (!name) throw new Oops('Pick a name.');
      if (room.phase !== 'lobby') throw new Oops('That game already started. Wait for the next round.', 409);
      if (room.players.length >= MAX_PLAYERS) throw new Oops('That game is full.', 409);
      if (room.players.some(p => p.name.toLowerCase() === name.toLowerCase())) throw new Oops('Somebody already took that name.', 409);
      const p = addPlayer(room, name); return send(res, 200, { code: room.code, key: p.token });
    }
    if (route === '/api/state') {
      const { room, isHost, me } = enter(auth); if (!isHost && !me) throw new Oops("You're not in this game.", 403);
      if (me) me.seen = Date.now(); room.touched = Date.now(); return send(res, 200, view(room, me, isHost));
    }
    if (route === '/api/cmd' && req.method === 'POST') {
      const b = await readJson(req), { room, isHost, me } = enter({ ...auth, ...b, key: auth.key, mkey: auth.mkey });
      if (isHost && Object.hasOwn(hostCmds, b.cmd)) hostCmds[b.cmd](room, b); else if (me && Object.hasOwn(playerCmds, b.cmd)) playerCmds[b.cmd](room, b, me); else throw new Oops('Not allowed', 403);
      save(room); return send(res, 200, view(room, me, isHost));
    }
    if (route === '/api/upload' && req.method === 'POST') {
      const { room, me } = enter(auth); if (!me) throw new Oops("You're not in this game.", 403);
      if (room.phase !== 'making' || !(me.holdUntil > Date.now())) throw new Oops('Time is up. Uploads are closed.', 409);
      return send(res, 200, { file: await upload(req, room, me, q.get('kind') === 'cover' ? 'cover' : 'audio') });
    }
    if (route === '/api/zip') { const { room, isHost } = enter(auth); if (!isHost) throw new Oops('Only the host can download everything.', 403); return await zip(res, room); }
    const f = /^\/media\/([A-Z]{4})\/([\w-]+\.(\w+))$/.exec(route);
    if (f && TYPES[f[3]] && rooms.has(f[1])) return sendFile(req, res, path.join(DATA, f[1], f[2]), TYPES[f[3]], { 'Cache-Control': 'private, max-age=86400' });
    if (route.startsWith('/api') || route.startsWith('/media')) throw new Oops('Not found', 404);

    const page = /^\/(host|[A-Za-z]{4})?$/.test(route) ? '/index.html' : path.posix.normalize(decodeURIComponent(route));
    const file = path.join(PUBLIC, page); if (!file.startsWith(PUBLIC + path.sep) || !STATIC[path.extname(file)]) throw new Oops('Not found', 404);
    sendFile(req, res, file, STATIC[path.extname(file)], { 'Cache-Control': page.startsWith('/fonts') ? 'max-age=604800' : 'no-cache' });
  } catch (e) {
    if (!(e instanceof Oops)) console.error(e);
    if (!req.complete) res.setHeader?.('Connection', 'close');
    send(res, e.status || 500, { error: e instanceof Oops ? e.message : 'Something broke on the server.' });
  }
}).listen(PORT, () => {
  console.log(`\n  BURNER is running with ${ARTISTS.length} artists.\n\n  Host screen:  http://localhost:${PORT}/host`);
  for (const l of Object.values(require('os').networkInterfaces()).flat()) if (l.family === 'IPv4' && !l.internal) console.log(`  Same Wi-Fi:   http://${l.address}:${PORT}`);
  console.log('');
});
