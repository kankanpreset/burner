// One page, two roles. /host is the shared screen; everything else is a player's phone.
// The page polls the server about once a second and redraws a screen only when it changes.
const $ = (s, r = document) => r.querySelector(s), app = $('#app'), audio = $('#player');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const isHost = location.pathname === '/host';
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); } catch { /* private window */ } } };
const SEAT = isHost ? 'burner-host' : 'burner-seat';
let seat = store.get(SEAT), S = null, offset = 0, shown = '', listenHere = false, uploading = false, misses = 0;
{ const c = (location.pathname.match(/^\/([A-Za-z]{4})$/) || [])[1]; if (!isHost && c && seat && seat.code !== c.toUpperCase() && c.toLowerCase() !== 'host') seat = null; } // a new room's link beats an old seat
const now = () => Date.now() + offset;
const media = f => `/media/${S.code}/${f}`;
const clock = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const inkSize = t => t.length > 12 ? 10.5 : t.length > 7 ? 13 : 16;   // marker writing shrinks for long names
const cd = (p, cls = '', text = p.name, art) => `<div class="cd ${cls} ${art ? 'art' : ''}" style="--c:${esc(p.color)};--tilt:${(p.id || 'a').charCodeAt(0) * 37 % 360}deg${art ? `;--art:url('${media(art)}')` : ''}">${text && !art ? `<span class="pen" style="font-size:${inkSize(text)}cqw">${esc(text)}</span>` : ''}</div>`;
const person = p => `<span class="person">${cd(p, 'mini', '')}<b>${esc(p.name)}</b></span>`;

let toastT; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3200); }

async function api(path, opt = {}) {
  const r = await fetch(path, { ...opt, headers: { ...(seat && { 'x-key': seat.key, ...(seat.me && { 'x-me': seat.me }) }), ...opt.headers } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(b.error || 'Something went wrong.'), { status: r.status });
  return b;
}
async function cmd(name, body = {}) {
  try { take(await api('/api/cmd', { method: 'POST', body: JSON.stringify({ code: seat.code, cmd: name, ...body }) })); return true; }
  catch (e) { toast(e.message); return false; }
}
let best = Infinity;
function take(s, trip = 400) {
  if (S && s.code === S.code && s.v < S.v) return;             // an older answer arrived late
  if (trip < best) { best = trip; offset = s.now + trip / 2 - Date.now(); } best += 5;  // trust the quickest replies
  S = s; dress(s.theme); draw();
}
async function poll() {
  if (seat) try {
    const t = Date.now(), s = await api(`/api/state?code=${seat.code}`); misses = 0; take(s, Date.now() - t);
  } catch (e) {
    if (e.status === 404 || e.status === 403) { seat = null; S = null; store.set(SEAT, null); shown = ''; draw(); toast(e.message); }
    else if (++misses === 4) toast('Lost the connection. Trying again...');
  }
  setTimeout(poll, S?.phase === 'wheel' ? 500 : 1000);
}

// screen(key, html): swap the page only when the key changes, so inputs and wheels survive polling
function screen(key, html, after) { if (shown === key) return false; shown = key; app.innerHTML = html; after?.(); return true; }
const set = (sel, html) => { const e = $(sel); if (e && e.dataset.h !== html) { e.dataset.h = html; e.innerHTML = html; } };
const on = (sel, fn, ev = 'click') => { const e = $(sel); if (e) e.addEventListener(ev, fn); };
const coverBox = (t, cls = 'cover') => t.cover ? `<div class="${cls}" style="background-image:url('${media(t.cover)}')"></div>` : `<div class="${cls} pen">${esc(t.title)}</div>`;

// Wheel ---------------------------------------------------------------------------
const THEMES = { Disc: ['#0d0e12', '#c9d4ff'], Blood: ['#1a0509', '#ff5c77'], Slime: ['#0a130c', '#b8f53d'], Cobalt: ['#0b0f2e', '#7f95ff'], Loosies: ['#171717', '#ff8a5c'] };
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
function dress(t) { const r = document.documentElement; if (!THEMES[t] || r.dataset.theme === t) return; r.dataset.theme = t; $('meta[name=theme-color]').content = THEMES[t][0]; store.set('burner-look', t); }
let IDLE = ['Nettspend', 'xaviersobased', 'OsamaSon', 'Che', 'fakemink', 'EsDeeKid', 'Molly Santana', 'Nino Paid', 'slayr', 'Lucy Bedroque', 'prettifun', 'Sk8star'], ticked = -1, face = null, faceKey = '';
function paintFace(names, size) { // the wheel is drawn once per spin, then only rotated
  const c = document.createElement('canvas'), R = size / 2, x = c.getContext('2d'), a = 2 * Math.PI / names.length; c.width = c.height = size;
  x.translate(R, R); const paint = [1, 2, 3, 4, 5].map(n => css('--w' + n)), ink = css('--ink');
  names.forEach((n, i) => {
    const k = names.length % 5 === 1 && i === names.length - 1 ? 2 : i % 5; x.save(); x.rotate(i * a);
    x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, R * .94, -a / 2, a / 2); x.closePath(); x.fillStyle = paint[k]; x.fill(); x.lineWidth = R * .006; x.strokeStyle = ink; x.stroke(); x.restore();
  });
  const shine = x.createConicGradient(.4, 0, 0); [0, .34, 0, .2, 0, .3, 0, .16, 0].forEach((v, i) => shine.addColorStop(i / 8, `rgba(255,255,255,${v})`));
  x.beginPath(); x.arc(0, 0, R * .94, 0, 7); x.fillStyle = shine; x.fill();
  names.forEach((n, i) => {
    x.save(); x.rotate(i * a); let f = R * Math.min(.08, a * .28); x.font = `${f}px Dela Gothic One, Impact, sans-serif`; const room = R * .54, w = x.measureText(n).width; if (w > room) x.font = `${f *= room / w}px Dela Gothic One, Impact, sans-serif`;
    x.fillStyle = ink; x.textAlign = 'right'; x.textBaseline = 'middle'; x.fillText(n, R * .88, 0); x.restore();
  });
  x.beginPath(); x.arc(0, 0, R * .965, 0, 7); x.lineWidth = R * .05; x.strokeStyle = css('--rim'); x.stroke();
  x.fillStyle = css('--paper'); names.forEach((_, i) => { x.beginPath(); x.arc(R * .965 * Math.cos((i + .5) * a), R * .965 * Math.sin((i + .5) * a), R * .011, 0, 7); x.fill(); });
  return c;
}
// One spin, 0 to 1: a small wind-up backwards, a hard launch, then a long slow crawl to the answer.
const WIND = .06, PUSH = .1, DRAG = 3.4;
function travel(t) {
  if (t < WIND) return -.012 * Math.sin(t / WIND * Math.PI / 2);
  const s = (t - WIND) / (1 - WIND), tail = (1 - PUSH) / (DRAG + 1), all = PUSH / 2 + tail;
  const p = s < PUSH ? s * s / (2 * PUSH) : PUSH / 2 + tail * (1 - Math.pow((1 - s) / (1 - PUSH), DRAG + 1));
  return -.012 + 1.012 * p / all;
}
const smooth = v => { v = Math.min(1, Math.max(0, v)); return v * v * (3 - 2 * v); };
let last = 0, flap = 0;
function drawWheel() {
  const c = $('#wheel'); if (!c || !S) return;
  const size = Math.round(c.clientWidth * Math.min(2, devicePixelRatio || 1)); if (!size) return;
  if (c.width !== size) c.width = c.height = size;
  const cur = S.wheel?.cur, names = cur?.names || IDLE, a = 2 * Math.PI / names.length, key = size + names.join() + document.fonts.status + document.documentElement.dataset.theme;
  if (key !== faceKey) { faceKey = key; face = paintFace(names, size); }
  const x = c.getContext('2d'), R = size / 2; let angle = now() / 9000, lit = 0;
  if (cur) {
    const t = Math.min(1, Math.max(0, (now() - cur.at) / cur.dur)), after = (now() - cur.at - cur.dur) / 1000;
    angle = -(cur.win + cur.lean) * a - (1 - travel(t)) * Math.PI * 2 * 9;
    lit = smooth(after / .35);
    const step = Math.floor(angle / a + .5); if (step !== ticked) { ticked = step; if (t > 0 && t < 1) { flap = Math.min(1, flap + .8); if (isHost) tick(); } }
        if (t === 1 && landedFor !== cur.at) { landedFor = cur.at; if (isHost && after < 1) chime(); draw(); }
  }
  flap *= .86; $('#flap').style.transform = `translateY(-50%) rotate(${-26 * flap}deg)`;
  const moved = Math.abs(angle - last); last = angle;
  x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, size, size);
  x.translate(R, R);
  const blur = cur && moved > .035 && moved < 1.5 ? Math.min(7, Math.ceil(moved / .02)) : 1;
  for (let i = 0; i < blur; i++) { x.save(); x.globalAlpha = 1 / (i + 1); x.rotate(angle - moved * i / blur); x.drawImage(face, -R, -R); x.restore(); }
  if (lit) { // everything but the winner goes dark
    x.save(); x.rotate(angle + cur.win * a); x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, R * .94, a / 2, 2 * Math.PI - a / 2); x.closePath(); x.globalAlpha = .72 * lit; x.fillStyle = css('--bg'); x.fill();
    x.globalAlpha = lit; x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, R * .94, -a / 2, a / 2); x.closePath(); x.lineWidth = R * .014; x.strokeStyle = css('--paper'); x.stroke(); x.restore();
  }
}
let ctx, landedFor = 0;
function beep(f, at, long, vol, type) { // needs one click on the page first, which starting the game provides
  try { ctx ||= new AudioContext(); if (ctx.state !== 'running') return; const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at; o.type = type; o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + long); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + long + .01); } catch { /* no sound, no problem */ }
}
const tick = () => beep(1500, 0, .025, .05, 'square'), chime = () => [392, 494, 587, 784].forEach((f, i) => beep(f, i * .06, 1.1, .08, 'triangle'));
document.addEventListener('pointerdown', () => { try { ctx ||= new AudioContext(); ctx.resume(); } catch { /* fine */ } }, { once: true });
const wheelHtml = `<div class="wheel"><canvas id="wheel" role="img" aria-label="Artist wheel"></canvas><i id="flap"></i><button id="hub" class="hub" disabled></button></div>`;
// Who is up, and what the wheel just said. The answer waits for the wheel to stop.
function wheelNews() {
  const w = S.wheel, cur = w.cur, who = cur && S.players.find(p => p.id === cur.pid), up = S.players.find(p => p.id === w.turn), still = cur && now() < cur.at + cur.dur;
  if (up) return `${person(up)}<h1>${up.id === S.me?.id ? 'Your spin' : 'is up next'}</h1>`;
  if (still && who) return `${person(who)}<h1>is getting...</h1>`;
  if (who) return `${person(who)}<h1>got ${esc(cur.names[cur.win])}</h1>`;
  return '<h1>Here we go</h1>';
}
const known = p => { const c = S.wheel?.cur; return p.artist || (c && c.pid === p.id && now() >= c.at + c.dur ? { name: c.names[c.win], lane: '' } : null); };

// Shared by the host screen and everyone's own page ------------------------------------
let info = null, pickAudio = null, pickCover, title = '';   // pickCover: undefined = keep, null = none, Blob = new
const me = () => S.me, logo = '<span class="logo">BURNER</span>';
function castList(discs) {
  const turn = S.wheel?.turn;
  set('#cast', S.players.map(p => {
    const a = known(p), line = S.phase === 'making' ? (p.done ? 'Song is in' : p.busy ? 'Uploading...' : 'Still cooking') : a ? a.lane : turn === p.id ? 'Spinning now' : 'Waiting';
    return `<li class="${p.done ? 'in' : ''} ${turn === p.id ? 'now' : ''}">${cd(p, discs ? (p.done ? '' : 'burning') : 'mini', discs ? p.name : '')}<div>${discs ? '' : `<span>${esc(p.name)}</span>`}<b>${a ? esc(a.name) : '?'}</b><small>${esc(line)}</small></div></li>`;
  }).join(''));
}
const makeHtml = m => `<div class="brief"><p>Make a song in the style of</p><h1>${esc(m.artist.name)}</h1><p>${esc(m.artist.lane)}. <a target="_blank" rel="noopener" href="https://soundcloud.com/search?q=${encodeURIComponent(m.artist.name)}">Hear them on SoundCloud</a></p></div>
  <form class="stack" id="form"><label>Song title<input id="title" type="text" maxlength="60" autocomplete="off" placeholder="untitled_final_FINAL"></label>
  <div class="drops"><div class="drop" id="dropA">${cd({ color: '#dfe3ea' }, 'thumb', '')}<div><b id="aName">Choose your song</b><span>MP3, WAV, M4A, OGG or FLAC, up to 60 MB</span></div><input id="audio" type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac" aria-label="Song file"></div>
  <div class="drop" id="dropC"><div class="cover thumb" id="cThumb"></div><div><b id="cName">Choose a cover</b><span>Any picture. Skip it for a blank burned disc</span></div><input id="cover" type="file" accept="image/*" aria-label="Cover picture"></div></div>
  <div class="bar" id="bar" hidden><i></i></div><button class="wide" id="send">Turn it in</button><p id="state" role="status"></p></form>`;
function makeWire() {
  const m = me(); $('#title').value = title || m.song?.title || ''; on('#title', e => { title = e.target.value; }, 'input');
  on('#audio', e => chooseAudio(e.target.files[0]), 'change'); on('#cover', e => chooseCover(e.target.files[0]), 'change');
  for (const d of ['#dropA', '#dropC']) { const el = $(d); el.ondragover = () => el.classList.add('over'); el.ondragleave = el.ondrop = () => el.classList.remove('over'); }
  on('#form', e => { e.preventDefault(); turnIn(); }, 'submit');
  if (m.song) { $('#aName').textContent = 'Your song is in. Pick another to replace it'; if (m.song.cover) thumb(media(m.song.cover)); }
}
function makeState() {
  const m = me(); if (uploading) return;
  $('#send').textContent = m.song ? 'Update it' : 'Turn it in'; $('#send').disabled = S.landing; $('#state').textContent = S.landing ? "Time's up." : m.song ? `"${m.song.title}" is turned in. You can swap it until time runs out.` : '';
}
// The ballot: every song side by side, pick one. The little button replays a song on this device only.
const ballotHtml = '<h1>Who had the best song?</h1><p class="soft" id="said"></p><ul class="ballot" id="ballot"></ul>';
function ballotWire() {
  audio.pause();
  $('#ballot').onclick = e => {
    const h = e.target.closest('[data-hear]'), v = e.target.closest('[data-pick]');
    if (h) { const src = media(h.dataset.hear); if (audio.src.endsWith(src) && !audio.paused) return audio.pause(); if (!audio.src.endsWith(src)) audio.src = src; audio.play().catch(() => toast("This browser can't play that file. Try Chrome.")); }
    else if (v) cmd('vote', { pick: v.dataset.pick });
  };
}
function ballotState() {
  set('#ballot', S.songs.map(t => { const on = S.me?.vote === t.id; return `<li class="${on ? 'on' : ''}">${cd({ color: t.color, id: t.id }, '', t.title, t.cover)}<button class="play" data-hear="${esc(t.audio)}" aria-label="Play ${esc(t.title)}"></button><h3>${esc(t.title)}</h3><p>${esc(t.name)} as <b>${esc(t.artist.name)}</b></p>${t.can ? `<button class="${on ? '' : 'alt'} wide" data-pick="${t.id}" aria-pressed="${on}">${on ? 'Your pick' : 'Vote'}</button>` : S.me ? '<span class="own">Your song</span>' : ''}</li>`; }).join(''));
  $('#said').textContent = !S.me ? 'Everyone votes on their own device.' : S.me.vote ? "Vote is in. You can still change it." : S.songs.length < 3 ? 'Pick one.' : "Pick one. You can't pick your own.";
}
const votes = n => `${n} ${n === 1 ? 'vote' : 'votes'}`;
const champs = () => S.results.filter(r => r.votes === S.results[0].votes);
function winnerHtml() { // ties share the middle; tap a disc to hear that one
  const w = champs(), a = w[0]; if (!a) return '<h1>Nobody turned in a song</h1>';
  const names = w.map(r => esc(r.name)).join(w.length > 2 ? ', ' : ' and ');
  return `<h2>${w.length > 1 ? `${names} tie` : `${names} wins`}</h2><div class="champs">${w.map((r, i) => `<button class="bare" data-champ="${i}" aria-label="Play ${esc(r.title)}">${bigDisc(r, r.color, w.length > 1 ? 'tied' : 'winner', !i)}</button>`).join('')}</div><div class="what"><h1 id="wTitle"></h1><p id="wLine"></p></div>${deck}`;
}
function winnerWire(play) {
  const w = champs(); if (!w.length) return audio.pause(); deckWire();
  const show = (i, go) => {
    $('#disc')?.removeAttribute('id'); const d = $(`[data-champ="${i}"] .cd`), r = w[i]; d.id = 'disc'; d.classList.add('spinning');
    $('#wTitle').textContent = r.title; $('#wLine').textContent = `${r.name} in the style of ${r.artist.name}, ${votes(r.votes)}`;
    audio.src = media(r.audio); if (go) audio.play().catch(() => {});
  };
  $('.champs').onclick = e => { const b = e.target.closest('[data-champ]'); if (!b) return; if (b.querySelector('#disc')) $('#pp').click(); else show(+b.dataset.champ, true); };
  show(0, play);
}
function wheelButtons() {
  const got = me() && known(S.players.find(p => p.id === me().id)), re = $('#re');
  re.hidden = !(got && me().rerolls > 0 && !me().queued); re.textContent = `Re-spin mine (${me()?.rerolls} left)`;
}
const board = (list = S.results, from = 1) => list.map((r, i) => `<li><b class="n">${i + from}</b>${cd({ color: r.color, id: r.id }, '', r.title, r.cover)}<div><h3>${esc(r.title)}</h3><span>${esc(r.name)} as ${esc(r.artist.name)}</span></div><b class="pts">${votes(r.votes)}</b></li>`).join('');

const head = (right = '') => `<header>${logo}${right}</header>`;
const bigDisc = (t, color, cls = '', main = true) => `<div ${main ? 'id="disc"' : ''} class="cd big-cd ${cls} ${t.cover ? 'art' : ''}" style="--c:${color}${t.cover ? `;--art:url('${media(t.cover)}')` : ''}">${t.cover ? '' : `<span class="pen" style="font-size:${inkSize(t.title) * .8}cqw">${esc(t.title)}</span>`}</div>`;
const deck = '<div class="deck"><button class="play" id="pp" aria-label="Play or pause"></button><span id="cur">0:00</span><input id="seek" type="range" min="0" max="1000" value="0" aria-label="Position"><span id="dur"></span></div>';
function deckWire() {
  on('#pp', () => { if (audio.paused) audio.play().catch(() => toast("This browser can't play that file. Try Chrome.")); else audio.pause(); });
  on('#seek', e => { if (audio.duration) audio.currentTime = e.target.value / 1000 * audio.duration; }, 'input');
}

// Host: the shared screen, where the host also plays --------------------------------------
const NEED = ['The wheel needs 2 players.', 'One more player and you can spin.'];
const HOST = {
  lobby() {
    pickAudio = null; pickCover = undefined; title = '';
    const url = location.origin + '/' + S.code;
    screen('lobby', `<section class="tv">${head()}<div class="col"><p class="soft">Join at <b>${esc(location.host)}</b></p><div class="code">${S.code}</div><div class="row"><button id="copy" class="alt">Copy the link</button><details class="qrbox"><summary class="btn alt">Show QR code</summary><div class="qr" id="qr"></div></details></div>
      <h2 id="count"></h2><ul class="rack" id="crew"></ul><form id="too" class="inline" hidden><label>Playing too?<input id="tooName" type="text" maxlength="16" placeholder="Your name" autocomplete="nickname"></label><button class="alt">Join in</button></form>
      <button id="start" class="huge">Spin the wheel</button><p class="soft" id="need"></p>
      <details class="rules"><summary><span id="sum"></span> <u>Change</u></summary><div class="set"><div>Minutes <button class="alt" data-m="-5" aria-label="Less time">-</button><output id="min"></output><button class="alt" data-m="5" aria-label="More time">+</button></div><div>Re-spins <button class="alt" data-r="-1" aria-label="Fewer re-spins">-</button><output id="rer"></output><button class="alt" data-r="1" aria-label="More re-spins">+</button></div><div>Colors <span class="themes" id="themes">${Object.entries(THEMES).map(([n, c]) => `<button data-t="${n}" style="--a:${c[0]};--b:${c[1]}" aria-label="${n}" title="${n}"></button>`).join('')}</span></div></div><div class="lanes" id="lanes"></div></details></div></section>`, () => {
      const q = qrcode(0, 'M'); q.addData(url); q.make(); $('#qr').innerHTML = q.createSvgTag({ scalable: true, margin: 0 });
      on('#copy', () => navigator.clipboard?.writeText(url).then(() => toast('Link copied'), () => toast(url)));
      on('#too', async e => { e.preventDefault(); try { const j = await api('/api/join', { method: 'POST', body: JSON.stringify({ code: S.code, name: $('#tooName').value }) }); seat.me = j.key; store.set(SEAT, seat); take(await api(`/api/state?code=${seat.code}`)); } catch (err) { toast(err.message); } }, 'submit');
      on('#start', () => S.players.length < 2 ? toast(NEED[S.players.length]) : cmd('start')); $('#themes').onclick = e => { const t = e.target.dataset?.t; if (t) cmd('settings', { theme: t }); };
      app.querySelectorAll('[data-m]').forEach(b => b.onclick = () => cmd('settings', { minutes: Math.max(1, S.minutes === 1 && +b.dataset.m > 0 ? 5 : S.minutes + +b.dataset.m) }));
      app.querySelectorAll('[data-r]').forEach(b => b.onclick = () => cmd('settings', { rerolls: S.rerolls + +b.dataset.r }));
      $('#lanes').onclick = e => { const l = e.target.dataset?.lane; if (l) cmd('settings', { lanes: S.lanes.includes(l) ? S.lanes.filter(x => x !== l) : [...S.lanes, l] }); };
      $('#crew').onclick = e => { const b = e.target.closest('[data-kick]'); if (!b) return; if (b.dataset.sure) cmd('kick', { id: b.dataset.kick }); else { b.dataset.sure = 1; b.querySelector('.pen').textContent = 'Remove?'; setTimeout(() => { $('#crew') && ($('#crew').dataset.h = ''); if (S?.phase === 'lobby') draw(); }, 2500); } };
    });
    const n = S.players.length; $('#count').textContent = n ? `${n} in the room` : 'Nobody in yet';
    $('#crew').classList.toggle('many', n > 7);
    set('#crew', S.players.map(p => `<li><button class="bare ${p.here ? '' : 'off'}" data-kick="${p.id}" title="Click to remove ${esc(p.name)}">${cd(p)}</button></li>`).join('') + '<li class="slot"></li>'.repeat(Math.max(0, 3 - n)));
    $('#too').hidden = !!S.me;
    for (const b of $('#themes').children) b.setAttribute('aria-pressed', b.dataset.t === S.theme);
    $('#sum').textContent = `${S.minutes} minutes, ${S.rerolls} ${S.rerolls === 1 ? 're-spin' : 're-spins'} each, ${info && S.lanes.length < info.lanes.length ? `${S.lanes.length} of ${info.lanes.length}` : 'all'} styles.`;
    $('#min').textContent = S.minutes; $('#rer').textContent = S.rerolls; $('#start').classList.toggle('dim', n < 2); $('#need').textContent = NEED[n] || '';
    set('#lanes', (info?.lanes || []).map(l => `<button data-lane="${esc(l.name)}" aria-pressed="${S.lanes.includes(l.name)}">${esc(l.name)} ${l.count}</button>`).join(''));
  },
  wheel() {
    screen('wheel' + S.round, `<section class="tv">${head(`<span>Code <b>${S.code}</b></span>`)}<div class="col wide-col"><div class="news" id="news"></div><div class="wheelside">${wheelHtml}</div><ul class="cast" id="cast"></ul><div class="row"><button id="re" class="alt" hidden></button><button id="go" disabled>Start the clock</button></div><p class="soft" id="hint"></p></div></section>`, () => { on('#go', () => cmd('go')); on('#hub', () => cmd('spin')); on('#re', () => cmd('respin')); });
    set('#news', wheelNews()); castList(); wheelButtons();
    const h = $('#hub'); h.disabled = !S.wheel.turn; h.textContent = S.wheel.turn ? 'SPIN' : ''; h.classList.toggle('go', !!S.wheel.turn);
    $('#go').disabled = !S.wheel.ready; $('#hint').textContent = S.wheel.ready ? (S.rerolls ? "Hate yours? Re-spin now. Once the clock starts, it's locked." : 'Everyone has an artist.') : 'Hit SPIN when your name comes up.';
  },
  making() {
    screen('making' + S.round + !!S.me, `<section class="tv">${head('<div class="row"><button class="bare" id="more">Add 5 minutes</button><button class="bare" id="stop">End early</button></div>')}<div class="col"><div class="clock" id="time"></div><ul class="rack" id="cast"></ul><p id="hint"></p>${S.me ? `<div class="card">${makeHtml(S.me)}</div>` : ''}</div></section>`, () => {
      on('#more', () => cmd('addTime', { minutes: 5 }));
      on('#stop', e => { const b = e.currentTarget; if (b.dataset.sure) return cmd('endEarly'); b.dataset.sure = 1; b.textContent = 'Sure? Click again'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'End early'; }, 3000); });
      if (S.me) makeWire();
    });
    $('#cast').classList.toggle('many', S.players.length > 6);
    castList(true); if (S.me) makeState(); const n = S.players.filter(p => p.done).length;
    $('#hint').textContent = S.landing ? 'Last uploads are landing...' : n === S.players.length ? 'Everybody is in. End early to play them.' : `${n} of ${S.players.length} songs in`;
  },
  listening() {
    const t = S.track;
    screen('listen' + S.round + t.key, `<section class="tv">${head(`<span>Song ${t.n} of ${t.of}</span>`)}<div class="col">${bigDisc(t, t.by.color)}<div class="what"><h1>${esc(t.title)}</h1><p>${esc(t.by.name)} in the style of <b>${esc(t.artist.name)}</b></p></div>${deck}<button id="next"></button></div></section>`, () => {
      audio.src = media(t.audio); audio.currentTime = 0;
      deckWire();
      on('#next', () => { audio.pause(); cmd('next'); });
    });
    $('#next').textContent = t.n < t.of ? 'Next song' : t.of > 1 ? 'Start the vote' : 'Show the winner';
  },
  voting() {
    screen('vote' + S.round, `<section class="tv">${head(`<span>Code <b>${S.code}</b></span>`)}<div class="col wide-col">${ballotHtml}<div id="voters"></div><button id="finish">Show the winner</button></div></section>`, () => { ballotWire(); on('#finish', () => cmd('finish')); });
    ballotState(); const n = S.voted.length;
    set('#voters', `<p>${n === S.players.length ? 'Everybody has voted' : `${n} of ${S.players.length} have voted`}</p><div class="row">${S.players.map(p => `<span class="${S.voted.includes(p.id) ? '' : 'off'}">${person(p)}</span>`).join('')}</div>`);
    $('#finish').disabled = !n; $('#finish').classList.toggle('alt', n < S.players.length);
  },
  results() {
    const first = champs().length, rest = S.results.slice(first);
    screen('results' + S.round, `<section class="tv">${head(`<div class="row"><a class="btn alt" href="/api/zip?code=${S.code}&key=${seat.key}" download>Download every song</a><button id="again">Play again</button></div>`)}<div class="col wide-col">${winnerHtml()}
      ${rest.length ? `<ol class="board">${board(rest, first + 1)}</ol>` : ''}<p class="soft">Playing again deletes these songs, so download them first.</p></div></section>`, () => {
      on('#again', () => { audio.pause(); cmd('again'); }); winnerWire(true);
    });
  },
};
const nth = n => n + (n > 3 && n < 21 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

// Player --------------------------------------------------------------------------------
const bar = () => `<header>${person(me())}<span>Code <b>${S.code}</b></span></header>`;
const PLAYER = {
  lobby() { pickAudio = null; pickCover = undefined; title = ''; screen('p-lobby', `<section class="phone">${bar()}<div class="grow center"><div class="mine">${cd(S.players.find(p => p.id === me().id) || me())}</div><h1>You're in</h1><p>When the game starts, everyone spins for an artist. Then you get <b id="pm"></b> minutes to make a song in their style.</p><p class="soft">Get your studio open now.</p></div></section>`); $('#pm').textContent = S.minutes; },
  wheel() {
    screen('p-wheel' + S.round, `<section class="phone">${bar()}<div class="news" id="news"></div><div class="wheelside">${wheelHtml}</div><button id="re" class="alt wide" hidden></button><ul class="cast" id="cast"></ul></section>`, () => { on('#hub', () => cmd('spin')); on('#re', () => cmd('respin')); });
    set('#news', wheelNews()); castList(); wheelButtons(); const mine = S.wheel.turn === me().id, h = $('#hub');
    if (mine && h.disabled) navigator.vibrate?.(80);
    h.disabled = !mine; h.textContent = mine ? 'SPIN' : ''; h.classList.toggle('go', mine);
  },
  making() {
    screen('p-make' + S.round, `<section class="phone make">${bar()}<div class="clock" id="time"></div><div class="card">${makeHtml(me())}</div></section>`, makeWire);
    makeState();
  },
  listening() {
    const t = S.track;
    screen('p-listen' + S.round + t.key, `<section class="phone">${bar()}<div class="playing">${cd({ color: t.by.color, id: t.key }, '', t.title, t.cover)}<div><h1>${esc(t.title)}</h1><p>${esc(t.by.name)} as <b>${esc(t.artist.name)}</b></p></div></div><button class="alt" id="hear"></button><p class="soft">${t.mine ? 'This one is yours. Act natural.' : 'Voting starts after the last song.'}</p></section>`, () => {
      audio.src = media(t.audio); audio.load();
      on('#hear', () => { listenHere = !listenHere; if (listenHere) audio.play().then(syncAudio, () => {}); else audio.pause(); draw(); });
    });
    $('#hear').textContent = listenHere ? 'Stop playing on this device' : "Can't hear the host? Play it here";
  },
  voting() {
    screen('p-vote' + S.round, `<section class="phone">${bar()}${ballotHtml}</section>`, ballotWire); ballotState();
  },
  results() {
    const i = S.results.findIndex(r => r.id === me().id), won = champs(), mine = S.results[i], place = mine && S.results.filter(r => r.votes > mine.votes).length + 1;
    screen('p-results' + S.round, `<section class="phone">${bar()}<h1>${!mine ? 'No song this time' : place > 1 ? `You came ${nth(place)}` : won.length > 1 ? 'You tied for first' : 'You won'}</h1>${winnerHtml()}<ol class="board">${board(S.results.slice(won.length), won.length + 1)}</ol><p class="soft">Stay here. The host can start another round.</p></section>`, () => winnerWire(listenHere));
  },
};
function chooseAudio(f) { if (!f) return; if (f.size > 60e6) return toast('That song is over 60 MB. Export it as an MP3.'); pickAudio = f; $('#aName').textContent = f.name; if (!$('#title').value) { title = $('#title').value = f.name.replace(/\.\w+$/, '').slice(0, 60); } }
const thumb = u => { $('#cThumb').style.backgroundImage = `url('${u}')`; };
async function chooseCover(f) { // shrink big photos to a 1000px square before sending
  if (!f) return;
  try {
    const img = await createImageBitmap(f), side = Math.min(img.width, img.height), c = document.createElement('canvas'), n = c.width = c.height = Math.min(1000, side);
    c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, n, n);
    pickCover = await new Promise(r => c.toBlob(r, 'image/jpeg', .88)); $('#cName').textContent = f.name; thumb(URL.createObjectURL(pickCover));
  } catch { toast("That picture won't open. Try a JPG or PNG."); }
}
const push = (blob, kind, share) => new Promise((ok, no) => {
  const x = new XMLHttpRequest(); x.open('POST', `/api/upload?code=${seat.code}&kind=${kind}`); x.setRequestHeader('x-key', seat.me || seat.key); x.setRequestHeader('Content-Type', 'application/octet-stream');
  x.upload.onprogress = e => { const i = $('#bar i'); if (i) i.style.width = share(e.loaded / e.total) + '%'; };
  x.onload = () => { let b = {}; try { b = JSON.parse(x.responseText); } catch { /* handled below */ } x.status === 200 ? ok(b.file) : no(new Error(b.error || 'The upload failed.')); };
  x.onerror = () => no(new Error('The upload failed. Check your connection and try again.')); x.send(blob);
});
async function turnIn() {
  if (uploading) return; const name = $('#title').value.trim();
  if (!name) { toast('Give your song a title.'); return $('#title').focus(); }
  if (!pickAudio && !me().song) return toast('Pick your song file.');
  if (!await cmd('hold')) return;
  uploading = true; $('#send').disabled = true; $('#send').textContent = 'Burning...'; $('#bar').hidden = false; $('#bar i').style.width = 0;
  try {
    const body = { title: name };
    if (pickAudio) body.audio = await push(pickAudio, 'audio', p => p * 92);
    if (pickCover) body.cover = await push(pickCover, 'cover', p => 92 + p * 8);
    if (await cmd('submit', body)) { pickAudio = null; pickCover = undefined; toast('Your song is in'); if ($('#aName')) $('#aName').textContent = 'Your song is in. Tap to replace it'; }
  } catch (e) { toast(e.message); cmd('release'); }
  uploading = false; if ($('#bar')) $('#bar').hidden = true; draw();
}

// Playback: the host's player is the source; anyone else can follow along
const ICON = { play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 3l15 9-15 9z"/></svg>', pause: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 3h5v18H5zM14 3h5v18h-5z"/></svg>' };
if (isHost) for (const ev of ['play', 'pause', 'seeked']) audio.addEventListener(ev, () => { if (S?.phase === 'listening') cmd('play', { on: !audio.paused && !audio.ended, pos: audio.currentTime }); });
audio.addEventListener('error', () => { if (isHost && S?.phase === 'listening' && audio.src) toast("This browser can't play that file. Try Chrome, or skip it."); });
function syncAudio() {
  const p = S?.track?.play; if (isHost || !listenHere || S?.phase !== 'listening' || !p) return;
  const at = p.pos + (p.on ? (now() - p.at) / 1000 : 0);
  if (Math.abs(audio.currentTime - at) > .35 && at < (audio.duration || 1e9)) audio.currentTime = at;
  if (p.on && audio.paused && at < (audio.duration || 1e9)) audio.play().catch(() => {}); if (!p.on && !audio.paused) audio.pause();
}

// Front door -------------------------------------------------------------------------------
function door() {
  const fan = '<p class="note">A fan game. Not connected to any of the artists on the wheel.</p>', blank = t => cd({ color: '#dfe3ea' }, 'spinning', t);
  if (isHost) return screen('h-door', `<section class="tv">${head('<a href="/">Join a room</a>')}<div class="col narrow"><div class="hero">${blank('demo 4 u')}</div><h1>35 minutes to burn one</h1><p class="soft">Spin for an underground artist, make a song in their style, then play them all and vote.</p><form id="open" class="stack"><label>Your name<input id="hostName" type="text" maxlength="16" autocomplete="nickname"></label><button>Open a room</button></form><button class="bare link" id="watch">Host without playing</button></div><footer>${fan}</footer></section>`, () => {
    const open = async name => { try { seat = await api('/api/new', { method: 'POST', body: JSON.stringify({ name }) }); store.set(SEAT, seat); best = Infinity; take(await api(`/api/state?code=${seat.code}`)); } catch (e) { toast(e.message); } };
    on('#open', e => { e.preventDefault(); const n = $('#hostName').value.trim(); if (!n) { toast('Type your name first.'); return $('#hostName').focus(); } open(n); }, 'submit'); on('#watch', () => open('')); $('#hostName').focus();
  });
  const code = (location.pathname.slice(1).match(/^[A-Za-z]{4}$/) || [''])[0].toUpperCase();
  screen('p-door', `<section class="tv">${head('<a href="/host">Host a game</a>')}<div class="col narrow"><div class="hero">${blank('')}</div><h1>Get in the room</h1><form class="stack" id="join"><label>Room code<input id="code" type="text" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" value="${code}"></label><label>Your name<input id="name" type="text" maxlength="16" autocomplete="nickname"></label><button>Join</button></form></div><footer>${fan}</footer></section>`, () => {
    $(code ? '#name' : '#code').focus();
    on('#join', async e => { e.preventDefault(); try { seat = await api('/api/join', { method: 'POST', body: JSON.stringify({ code: $('#code').value.trim(), name: $('#name').value }) }); store.set(SEAT, seat); history.replaceState(null, '', '/' + seat.code); best = Infinity; take(await api(`/api/state?code=${seat.code}`)); } catch (err) { toast(err.message); } }, 'submit');
  });
}
function draw() { if (!seat || !S) return door(); (isHost ? HOST : PLAYER)[S.phase](); }

(function frame() {
  if (S?.phase === 'voting') for (const b of document.querySelectorAll('[data-hear]')) { const p = !audio.paused && audio.src.endsWith(b.dataset.hear); if (b.dataset.p !== String(p)) { b.dataset.p = p; b.innerHTML = p ? ICON.pause : ICON.play; } } // things that move between polls
  if (S?.phase === 'wheel') drawWheel();
  if (S?.phase === 'making' && $('#time')) { const left = S.endsAt - now(), t = $('#time'), txt = clock(left); if (t.textContent !== txt) { t.textContent = txt; t.classList.toggle('low', left < 300e3); document.documentElement.style.setProperty('--burn', Math.min(1, Math.max(0, 1 - left / (S.minutes * 60e3))).toFixed(4)); document.title = txt + ' Burner'; } }
  if ((S?.phase === 'listening' || S?.phase === 'results') && $('#pp') && $('#disc')) {
    const p = !audio.paused; if ($('#pp').dataset.p !== String(p)) { $('#pp').dataset.p = p; $('#pp').innerHTML = p ? ICON.pause : ICON.play; $('#disc').classList.add('spinning'); }
    $('#disc').style.animationPlayState = p ? 'running' : 'paused'; const d = audio.duration || 0; if (d && document.activeElement !== $('#seek')) $('#seek').value = audio.currentTime / d * 1000; $('#cur').textContent = mmss(audio.currentTime); $('#dur').textContent = isFinite(d) && d ? mmss(d) : '';
  }
  requestAnimationFrame(frame);
})();
setInterval(() => { if (S?.phase !== 'making') document.title = 'Burner'; syncAudio(); }, 500);
addEventListener('beforeunload', e => { if (uploading) e.preventDefault(); });
api('/api/info').then(i => { info = i; if (i.names.length > 12) IDLE = [...i.names].sort(() => Math.random() - .5).slice(0, 20); if (S) draw(); }).catch(() => {});
dress(store.get('burner-look') || 'Disc'); draw(); poll();
