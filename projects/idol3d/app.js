'use strict';
const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const io = (a, b, t) => { t = clamp((t - a) / (b - a)); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
document.documentElement.classList.add('js');

/* ---------- the scooter: a photo card; tilted, the 3D shows inside it; pressed, the scooter comes out ---------- */
(async function hero() {
  const canvas = $('#stage'), load = $('#load'), ctl = $('#ctl'), hint = $('#drag'), pop = $('#pop'), text = $('.hero-text');
  let view;
  try { view = await SplatView(canvas, 'assets/scooter.splat.bin', 'assets/photo.webp', 'assets/empty.webp', p => { load.textContent = '3D 불러오는 중 ' + Math.round(p * 100) + '%'; }); }
  catch (e) { console.warn(e); load.classList.add('off'); $('#still').hidden = false; ctl.hidden = true; return; }
  load.classList.add('off'); canvas.classList.add('on'); window.__splat = view;
  const layout = () => { const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w > 820) { view.size = Math.min(w * .42, h * .68); view.cx = .68; view.cy = .42; }
    else { const top = text.offsetTop + text.offsetHeight + 14, room = h - top - ctl.offsetHeight - 34; view.size = Math.min(w * .92, room / 1.1); view.cx = .5; view.cy = (top + room / 2) / h; }
    view.dirty = true; };
  layout(); addEventListener('resize', layout); document.fonts.ready.then(layout);
  const P = view.PHOTO, REST = -36, EDGE = 24, ramp = (a, b, v) => { v = clamp((v - a) / (b - a)); return v * v * (3 - 2 * v); }, wrap = a => ((a + 180) % 360 + 360) % 360 - 180;
  const over = t => { t = clamp(t) - 1; return 1 + 2.6 * t * t * t + 1.6 * t * t; };   // a little past its place, then back
  let ang = 0, lean = 0, leanTo = 0, elev = 8, vel = 0, grab = null, visible = true, last = 0, slow = 0, nudge = 0;
  let open = false, out = 0, from = 0, tease = still ? -1 : 0;   // out: 0 in the card, 1 free of it
  const pose = () => {
    const d = wrap(ang + lean), a = Math.abs(d), s = Math.sign(d) || -1, go = open ? over((out - .1) / .75) : ramp(.12, .9, out), k = ramp(3, 20, a) * .9, up = ramp(.1, .7, out);
    view.flip = s * Math.max(clamp((a - 4) / 13), clamp(out / .22)); view.k = lerp(k, 1, go); view.room = 1 + 20 * ramp(.1, .3, out);
    view.card = 1 - (open ? ramp(.55, .95, out) : ramp(.2, .6, out)); view.tilt = d * Math.PI / 180; view.zoom = lerp(.93, 1.05, go) + (open ? .07 * Math.sin(Math.PI * clamp(out)) : 0);
    view.emptied = ramp(.12, .35, out); view.back = Math.max(0, view.zoom / .93 - 1) + .12 * up;   // the scooter grows towards you, the card stays behind
    view.az = P.az + d; view.el = lerp(P.el, elev, up); view.dirty = true;
  };
  view.go = (a, o = 0, going = true) => { tease = -1; ang = a; out = o; open = going; lean = leanTo = 0; pose(); view.draw(); };   // for screenshots
  const label = () => { pop.textContent = open ? '사진으로 돌아가기' : '눌러서 3D로 꺼내기'; hint.textContent = open ? '옆으로 끌어 돌려 보세요' : '옆으로 끌면 사진 속에서 입체가 비쳐요';
    ctl.classList.toggle('open', open); canvas.classList.toggle('open', open); };
  const turn = to => { if (to === open) return; tease = -1; open = to; vel = 0; nudge = 0; ang = wrap(ang + lean); lean = leanTo = 0; from = ang; label(); if (still) { out = +open; ang = open ? REST : 0; pose(); } };
  // the opening: the card tips once each way, so the photo flickers with depth, and rests as a photo
  const TEASE = [[0, 0], [900, 0], [1800, 19], [2900, -13], [3700, 0]];
  const at = t => { let i = 1; while (i < TEASE.length - 1 && t > TEASE[i][0]) i++; const [a, x] = TEASE[i - 1], [b, y] = TEASE[i]; return lerp(x, y, io(a, b, t)); };
  label(); pose(); ctl.classList.add('on');
  pop.addEventListener('click', () => turn(!open));
  const near = e => Math.abs(e.clientX - canvas.clientWidth * view.cx) < view.size * .62;
  const onCard = e => Math.abs(e.clientX - canvas.getBoundingClientRect().left - canvas.clientWidth * view.cx) < view.size * .52 && Math.abs(e.clientY - canvas.getBoundingClientRect().top - canvas.clientHeight * view.cy) < view.size * .52;
  canvas.addEventListener('pointerdown', e => { if (e.button) return; tease = -1; ang = wrap(ang + lean); lean = 0; grab = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: e.timeStamp, far: 0, id: e.pointerId }; canvas.setPointerCapture(e.pointerId); vel = 0; });
  canvas.addEventListener('pointermove', e => {
    if (!grab) { if (e.pointerType === 'mouse' && !still) { leanTo = open ? (e.clientX / canvas.clientWidth - view.cx) * 16 : near(e) ? clamp((e.clientX - canvas.clientWidth * view.cx) / view.size * 38, -19, 19) : 0; if (tease >= 0 && onCard(e)) tease = -1; } canvas.classList.toggle('press', !open && onCard(e)); return; }
    if (grab.id !== e.pointerId) return;
    grab.far = Math.max(grab.far, Math.hypot(e.clientX - grab.x0, e.clientY - grab.y0)); if (grab.far < 7) return;   // still a tap
    canvas.classList.add('dragging'); const d = (e.clientX - grab.x) * .34;
    if (open) { ang += d; vel = d; if (e.pointerType === 'mouse') elev = clamp(elev + (e.clientY - grab.y) * .06, 3, 14); }
    else ang += d * (ang * d > 0 ? clamp(1.15 - Math.abs(ang) / EDGE) : 1.15);   // the card gives less and less towards its edge
    grab.x = e.clientX; grab.y = e.clientY; pose(); });
  canvas.addEventListener('pointerup', e => { const g = grab; grab = null; canvas.classList.remove('dragging'); if (g && g.id === e.pointerId && g.far < 7 && e.timeStamp - g.t < 600 && !open && onCard(e)) turn(true); });
  canvas.addEventListener('pointercancel', () => { grab = null; canvas.classList.remove('dragging'); });
  canvas.addEventListener('pointerleave', () => { leanTo = 0; });
  canvas.tabIndex = 0;
  canvas.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); turn(!open); }
    else if (d) { e.preventDefault(); tease = -1; if (still) { ang = open ? ang + d * 6 : clamp(ang + d * 6, -EDGE + 4, EDGE - 4); pose(); } else if (open) vel = d * 1.2; else { nudge = d * 17; clearTimeout(canvas._n); canvas._n = setTimeout(() => { nudge = 0; }, 1100); } } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && open && $('#reader').hidden) turn(false); });
  new IntersectionObserver(([x]) => { visible = x.isIntersecting; }).observe(canvas);
  (function frame(now) {
    requestAnimationFrame(frame); if (!visible || document.hidden || view.lost || !$('#reader').hidden) { last = now; return; }
    const gap = now - last, busy = tease >= 0 || grab || Math.abs(vel) > .3 || (out > 0 && out < 1);
    if (busy && gap > 45 && ++slow > 8 && view.scale > .5) { slow = 0; view.scale *= .75; }   // weak graphics: draw fewer pixels
    const dt = Math.min(50, gap || 16); last = now; let moved = false;
    if (tease >= 0) { tease += dt; ang = at(tease); moved = true; if (tease > 3700) tease = -1; }
    if (out !== +open) {   // coming out it swings round to its side; going back it squares up to the photo first
      out = clamp(out + (open ? dt / 1250 : -dt / 1150)); moved = true;
      if (!grab) ang = open ? lerp(from, REST, ramp(.15, 1, out)) : lerp(0, from, ramp(.42, 1, out));
      if (!open && !out) ang = 0;
    }
    else if (!grab && open && Math.abs(vel) > .02) { ang += vel * dt / 16; vel *= Math.pow(.94, dt / 16); moved = true; }
    else if (!grab && !open && tease < 0 && Math.abs(nudge - ang) > .02) { ang += (nudge - ang) * (1 - Math.exp(-dt / 170)); moved = true; }   // let go, the card swings back
    if (!grab && Math.abs(leanTo - lean) > .02) { lean += (leanTo - lean) * (1 - Math.exp(-dt / 160)); moved = true; }
    if (moved) pose(); view.draw();
  })(performance.now());
})();

/* ---------- numbers: grey bar is full, the mint one fills in front of you, then the multiple counts up ---------- */
(function race() {
  if (still) return;
  const box = $('#race'), full = box.querySelector('.full'), fast = box.querySelector('.fast'), secs = $('#secs'), times = $('#times');
  const set = t => { const g = io(0, 900, t), m = clamp((t - 1000) / 1900), x = io(2900, 4300, t);
    full.style.transform = `scaleX(${g})`; fast.style.transform = `scaleX(${m})`; secs.textContent = (8.1 * m).toFixed(1) + '초'; times.textContent = lerp(1, 8.2, x).toFixed(1); };
  set(0);
  const ob = new IntersectionObserver(([e]) => { if (!e.isIntersecting) return; ob.disconnect(); const s = performance.now(); (function f(n) { const t = n - s; set(t); if (t < 4300) requestAnimationFrame(f); else set(1e5); })(s); }, { threshold: .45 });
  ob.observe(box.querySelector('.lanes'));
})();
const rise = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); rise.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
const watch = n => { if (!still) { n.classList.add('rise'); rise.observe(n); } };
document.querySelectorAll('.race h2,.facts>div,.story h2,.records h2,.team h2,.who>div').forEach(watch);

/* ---------- timeline ---------- */
const DAYS = [
  ['12월 3일', '원본 모델을 처음 돌린 날', '공개된 지 한 달 된 모델 Idol을 우리 컴퓨터에 설치하고 목표를 5배로 잡았어요.', 'plan'],
  ['12월 9일', '배운 게 아니라 외운 거였다', '첫 학습이 모두 같은 노이즈에서 출발한 것을 찾아내고, 처음부터 다시 가르쳤어요.', 'instructions/2'],
  ['12월 11일', '마흔 장으로 다시 재다', '여덟 장으로 흔들리던 결론이 마흔 장에서 분명해졌어요. 서비스까지 만들기로 한 날이기도 해요.', 'reports/13'],
  ['12월 12일', '첫 화면이 열리다', '사진을 올리고, 기다리고, 돌려 보는 화면 세 개를 하루에 만들었어요.', 'reports/35'],
  ['12월 14일', '스쿠터가 첫 화면이 되다', '큰 스쿠터가 도는 첫 화면을 고르고 군더더기를 뺐어요.', 'reports/52'],
  ['12월 21일', '백 번 올려 보다', '열 장씩 열 번 한꺼번에 올려 91건을 완성했고, 사라진 9건의 원인을 찾았어요.', 'test-result'],
  ['12월 22일', '동영상도 3D로', '화면 네 묶음을 합치고, 휴대폰 화면에서 찾은 문제 세 곳을 고쳤어요.', 'reports/64'],
  ['12월 23일', '마지막 점검', '사진과 동영상 모두 실제 서비스에서 3D까지 되는 것을 확인하고 보고서를 마쳤어요.', 'reports/65'],
  ['12월 24일', '발표', '사진 한 장이 3D가 되기까지를 화면 서른두 장으로 이야기했어요.', 'talk']
];
DAYS.forEach(([d, t, s, to]) => { const b = el('button', { type: 'button' }, el('span', { className: 'd', textContent: d }), el('span', {}, el('b', { textContent: t }), el('span', { textContent: s })));
  b.addEventListener('click', () => go(to)); const li = el('li', {}, b); watch(li); $('#timeline').append(li); });

/* ---------- records: list, reader, search ---------- */
let docs = []; const cache = {};
const docHTML = id => cache[id] ??= fetch('docs/' + id + '.html').then(r => { if (!r.ok) throw new Error(r.status); return r.text(); }).catch(e => { delete cache[id]; throw e; });
const listed = fetch('docs/index.json').then(r => r.json()).then(j => {
  docs = j; const groups = new Map(); j.forEach(d => groups.set(d.cat, [...(groups.get(d.cat) || []), d]));
  $('#shelf').replaceChildren(...[...groups].map(([cat, ds]) => { const g = el('div', { className: 'group' }, el('h3', { textContent: cat }), ...ds.map(d => row(d.title, d.date, d.desc, d.id))); watch(g); return g; }));
}).catch(() => { $('#shelf').textContent = '기록 목록을 불러오지 못했어요. 새로 고쳐 보세요.'; });
function row(title, when, text, to) {
  const s = el('span', { className: 's' }); s.append(...[].concat(text));
  const b = el('button', { className: 'item', type: 'button' }, el('b', { textContent: title }), el('span', { className: 'w', textContent: when }), s);
  b.addEventListener('click', () => go(to)); return b;
}
// Opened inside the room's screen, an extra history entry would swallow its "back to the room": replace instead of push there.
const framed = window !== window.parent;
let homeY = 0, pushed = false, route = location.hash;
const replace = h => { route = h; try { history.replaceState(null, '', h || location.pathname + location.search); } catch (e) {} };
function go(to) { if (framed) { replace('#/' + to); show(); } else { pushed = true; location.hash = '#/' + to; } }
function home() { if (framed || !pushed) { replace(''); show(); } else history.back(); }
addEventListener('hashchange', () => { route = location.hash; show(); });
async function show() {
  const m = route.match(/^#\/([\w-]+)(?:\/(\d+))?$/), reader = $('#reader');
  if (!m) { if (!reader.hidden) { reader.hidden = true; $('#home').hidden = false; document.title = 'IDOL 3D 기록 보관함'; scrollTo({ top: homeY, behavior: 'instant' }); } return; }
  await listed; const d = docs.find(x => x.id === m[1]); if (!d) return;
  if (reader.hidden) homeY = scrollY;
  $('#home').hidden = true; reader.hidden = false; document.title = d.title + ' · IDOL 3D';
  $('#r-top').textContent = $('#r-title').textContent = d.title; $('#r-date').textContent = d.date; $('#r-desc').textContent = d.desc; $('#r-fold').hidden = !d.n; $('#open-all').textContent = '모두 펼치기';
  const body = $('#r-body'); body.textContent = '불러오는 중'; scrollTo({ top: 0, behavior: 'instant' });
  try { body.innerHTML = await docHTML(d.id); } catch (e) { body.textContent = '이 기록을 불러오지 못했어요. 잠시 뒤 다시 열어 보세요.'; return; }
  body.querySelectorAll('input').forEach(i => i.setAttribute('aria-label', i.checked ? '끝난 일' : '남은 일'));
  body.querySelectorAll('.tbl').forEach(t => { if (t.scrollWidth > t.clientWidth) t.tabIndex = 0; });
  const part = m[2] && body.querySelector('#p' + (d.id === 'instructions' ? partNo(body, '지시 ' + m[2]) : m[2]));
  if (part) { part.open = true; const y = part.getBoundingClientRect().top + scrollY - 62; scrollTo({ top: y, behavior: 'instant' }); part.querySelector('summary').focus({ preventScroll: true }); }
  else $('#r-title').focus({ preventScroll: true });
}
const partNo = (body, name) => [...body.querySelectorAll('.part')].findIndex(p => p.querySelector('b').textContent === name) + 1;
$('#back').addEventListener('click', home);
$('#open-all').addEventListener('click', e => { const ps = [...document.querySelectorAll('.part')], open = ps.some(p => !p.open); ps.forEach(p => { p.open = open; }); e.target.textContent = open ? '모두 접기' : '모두 펼치기'; });
// closing a long part leaves you at its title, not somewhere further down
$('#r-body').addEventListener('click', e => { const s = e.target.closest('summary'); if (!s || !s.parentNode.open) return; const p = s.parentNode; requestAnimationFrame(() => { const y = p.getBoundingClientRect().top; if (y < 60) scrollBy({ top: y - 62, behavior: 'instant' }); }); });

let index = null, timer;
async function build() {
  await listed; index = [];
  await Promise.all(docs.map(async (d, k) => { const t = new DOMParser().parseFromString(await docHTML(d.id), 'text/html'), ps = [...t.querySelectorAll('.part')];
    const line = n => n.textContent.replace(/\s+/g, ' ').trim();
    if (ps.length) ps.forEach((p, i) => { const b = p.querySelector('b').textContent; index.push({ k: k * 1000 + i, to: d.id + '/' + (d.id === 'instructions' ? b.replace(/\D/g, '') : i + 1), title: b, when: d.title, text: line(p.querySelector('summary span')) + ' ' + line(p.querySelector('div')) }); });
    else index.push({ k: k * 1000, to: d.id, title: d.title, when: d.date, text: line(t.body) }); }));
  index.sort((a, b) => a.k - b.k);
}
async function search() {
  const q = $('#q').value.trim(), out = $('#found'); $('#shelf').hidden = !!q; if (!q) return out.replaceChildren();
  if (!index) { out.textContent = '찾는 중'; try { await build(); } catch (e) { index = null; out.textContent = '기록을 불러오지 못했어요. 다시 찾아보세요.'; return; } if ($('#q').value.trim() !== q) return; }
  const low = q.toLowerCase(), hits = index.map(x => ({ x, at: x.text.toLowerCase().indexOf(low), n: x.text.toLowerCase().split(low).length - 1 })).filter(h => h.n || h.x.title.toLowerCase().includes(low)).sort((a, b) => b.n - a.n);
  const rows = hits.slice(0, 30).map(({ x, at }) => { const a = Math.max(0, at - 40), t = x.text; return row(x.title, x.when, at < 0 ? t.slice(0, 120) : [(a ? '…' : '') + t.slice(a, at), el('mark', { textContent: t.slice(at, at + q.length) }), t.slice(at + q.length, at + q.length + 90) + '…'], x.to); });
  out.replaceChildren(el('p', { className: 'n', textContent: hits.length ? `"${q}"가 나오는 기록 ${hits.length}건` + (hits.length > 30 ? ' 가운데 많이 나오는 30건' : '') : `"${q}"가 나오는 기록이 없어요. 다른 말로 찾아보세요.` }), el('div', { className: 'group', style: 'margin-top:0' }, ...rows));
}
$('#q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 220); });
$('#search').addEventListener('submit', e => { e.preventDefault(); clearTimeout(timer); search(); });
show();
