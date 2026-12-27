/* A small WebGL2 viewer for the one 3D Gaussian Splatting scene on this page: our own model's scooter.
   k = 0 keeps every splat flat on the photo it came from, k = 1 gives it its depth back.
   In between it behaves like a lenticular print: behind each upright lens the photo gives way to the 3D, a strip at a time,
   as the angle changes (view.flip: 0 all photo, 1 all 3D; the sign says from which side of the lens).
   view.room is how far the 3D may reach: 1 is the card itself, as if seen through a window; larger lets it out. */
(function () {
'use strict';
const META = {"n":182286,"lo":[-0.343086,-0.24468,-0.302994],"hi":[0.330964,0.239825,0.30297],"s0":-8.111728,"s1":-4.619952};
const PHOTO = { az: 107.7037, el: 5.93247, dist: 1.78473, f: 1690.645, cx: 368.07, cy: 369.78, size: 768 };   // the camera of the input photo
const TEX = 1024, RAD = Math.PI / 180;

const LENSES = 44;
// which part of its lens a pixel looks at: the pixel's ray meets the plane of the print at u, -1..1 across it
const LENS = `uniform float uFlip;
float lens3d(float u){ float m = abs(uFlip); if (m > .999) return 1.; if (m < .001) return 0.;
  m = clamp(m * 1.7 - .35 + .35 * u * sign(uFlip), 0., 1.);              // the far side turns a little later, as on a real card
  float s = fract(u * ${LENSES / 2}.); if (uFlip < 0.) s = 1. - s; float w = .10;
  return m <= 0. ? 0. : smoothstep(-w, w, m * (1. + 2. * w) - w - s); }
`;

const VS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uA, uB, uC;            // centre + colour, covariance (two texels' worth)
uniform mat3 uR; uniform vec3 uEye, uPhotoEye, uPhotoFwd; uniform vec2 uView, uCentre; uniform float uF, uK, uDist, uFade;
uniform vec3 uNum, uNumV, uDen; in vec2 aQuad; in uint aIndex; out vec2 vP; out vec3 vU; out vec4 vCol;
vec4 unpack(float v){ uint u = floatBitsToUint(v); return vec4(u & 255u, (u >> 8) & 255u, (u >> 16) & 255u, u >> 24) / 255.; }
void main(){
  ivec2 t = ivec2(aIndex & 1023u, aIndex >> 10);
  vec4 a = texelFetch(uA, t, 0), b = texelFetch(uB, t, 0), c = texelFetch(uC, t, 0);
  vec3 p = a.xyz; mat3 S = mat3(b.x, b.y, b.z, b.y, b.w, c.x, b.z, c.x, c.y);
  float z0 = dot(p - uPhotoEye, uPhotoFwd), s = mix(uDist / z0, 1., uK);
  p = uPhotoEye + (p - uPhotoEye) * s;
  mat3 M = mat3(s) - (1. - uK) * s * outerProduct(uPhotoFwd, uPhotoFwd); S = M * S * transpose(M);
  vec3 q = uR * (p - uEye); vCol = unpack(a.w); vP = aQuad; gl_Position = vec4(2., 2., 2., 1.);
  if (q.z < .1) return;
  mat3 V = uR * S * transpose(uR);
  float iz = uF / q.z; vec3 j0 = vec3(iz, 0., -iz * q.x / q.z), j1 = vec3(0., iz, -iz * q.y / q.z);
  float A = dot(j0, V * j0) + .22, B = dot(j0, V * j1), C = dot(j1, V * j1) + .22;
  float m = .5 * (A + C), r = length(vec2(.5 * (A - C), B)), l1 = m + r, l2 = max(m - r, .05);
  vec2 e = abs(B) < 1e-5 ? (A >= C ? vec2(1., 0.) : vec2(0., 1.)) : normalize(vec2(B, l1 - A));
  vec2 o = aQuad.x * min(sqrt(l1) * 3., 900.) * e + aQuad.y * min(sqrt(l2) * 3., 900.) * vec2(-e.y, e.x);
  vec2 px = uCentre + uF * q.xy / q.z + o;
  gl_Position = vec4(px.x / uView.x * 2. - 1., 1. - px.y / uView.y * 2., 0., 1.); vCol.a *= uFade; vU = vec3(dot(uNum, vec3(px, 1.)), dot(uNumV, vec3(px, 1.)), dot(uDen, vec3(px, 1.)));
}`;
const FS = `#version 300 es
precision highp float; in vec2 vP; in vec3 vU; in vec4 vCol; uniform float uRoom; out vec4 o; ${LENS}
void main(){ float q = dot(vP, vP); if (q > 1.) discard; vec2 h = vU.xy / vU.z; if (uRoom < 5. && max(abs(h.x), abs(h.y)) > uRoom) discard; float a = vCol.a * exp(-4.5 * q) * lens3d(h.x); o = vec4(vCol.rgb * a, a); }`;
// the photo print behind the flat splats
const CVS = `#version 300 es
precision highp float; uniform mat3 uR; uniform vec3 uEye, uC0, uCx, uCy; uniform vec2 uView, uCentre; uniform float uF; in vec2 aQuad; out vec2 vP;
void main(){ vec3 q = uR * (uC0 + uCx * aQuad.x + uCy * aQuad.y - uEye); vec2 px = uCentre + uF * q.xy / q.z; vP = aQuad;
  gl_Position = vec4(px.x / uView.x * 2. - 1., 1. - px.y / uView.y * 2., 0., 1.); }`;
const CFS = `#version 300 es
precision highp float; in vec2 vP; uniform float uA, uShadow, uTilt, uEmptied; uniform sampler2D uPhoto, uEmpty; out vec4 o; ${LENS}
float box(vec2 p, vec2 b, float r){ vec2 d = abs(p) - b + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
void main(){ float w = fwidth(vP.x);
  if (uShadow > 0.) { float d = box(vP, vec2(.80), .05); float a = uA * .5 * (1. - smoothstep(-.16, .18, d)); o = vec4(0., 0., 0., a); return; }
  float d = box(vP, vec2(.992), .05), a = uA * (1. - smoothstep(-w, w, d));
  vec2 g = (vP - vec2(.02, .60)) / vec2(.80, .13); float sh = .30 * exp(-dot(g, g) * 1.5);
  vec3 c = vec3(.957, .957, .965) * (1. - sh);
  c = mix(c, texture(uEmpty, vP * .5 + .5).rgb, uEmptied);           // the outline the scooter leaves behind
  c = mix(texture(uPhoto, vP * .5 + .5).rgb, c, lens3d(vP.x));
  // the ribbed plastic: each lens is a little darker at its seam, and catches a soft band of light that slides with the angle
  float s = fract(vP.x * ${LENSES / 2}.), rib = 1. - pow(abs(s * 2. - 1.), 6.); float on = smoothstep(0., .02, abs(uTilt) + .02);
  c *= mix(1., .90 + .10 * rib, on); float g2 = vP.x + vP.y * .25 - uTilt * 5.; c += (.10 + .16 * (1. - abs(s * 2. - 1.))) * exp(-g2 * g2 * 9.) * smoothstep(.01, .06, abs(uTilt)) * .8;
  o = vec4(min(c, 1.) * a, a); }`;

const WORKER = `let P, n, fwd; const B = 65536, cnt = new Uint32Array(B);
onmessage = e => { const m = e.data;
  if (m.pos) { P = m.pos; n = P.length / 3; return; }
  const { f, order } = m, d = new Float32Array(n); let lo = 1e9, hi = -1e9;
  for (let i = 0; i < n; i++) { const v = P[i*3]*f[0] + P[i*3+1]*f[1] + P[i*3+2]*f[2]; d[i] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
  cnt.fill(0); const s = (B - 1) / (hi - lo || 1), key = new Uint16Array(n);
  for (let i = 0; i < n; i++) { const k = (hi - d[i]) * s | 0; key[i] = k; cnt[k]++; }   // far first
  let a = 0; for (let k = 0; k < B; k++) { const c = cnt[k]; cnt[k] = a; a += c; }
  for (let i = 0; i < n; i++) order[cnt[key[i]]++] = i;
  postMessage(order, [order.buffer]);
};`;

function direction(az, el) { return [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)]; }
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
function look(az, el, dist) {   // rows: right, down, forward
  const d = direction(az, el), eye = d.map(v => v * dist), f = d.map(v => -v), r = norm(cross(f, [0, 0, 1])), dn = cross(f, r);
  return { eye, f, r, dn, m: new Float32Array([r[0], dn[0], f[0], r[1], dn[1], f[1], r[2], dn[2], f[2]]) };
}

window.SplatView = async function (canvas, src, photoSrc, emptySrc, onProgress) {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('no webgl2');
  const picture = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('photo')); i.src = src; }), pictures = Promise.all([picture(photoSrc), picture(emptySrc)]); pictures.catch(() => {});
  const res = await fetch(src); if (!res.ok) throw new Error(res.status);
  const N = META.n, total = N * 16, raw = new Uint8Array(total); let got = 0;
  const rd = res.body.getReader();
  for (;;) { const { done, value } = await rd.read(); if (done) break; raw.set(value.subarray(0, total - got), got); got += value.length; onProgress && onProgress(Math.min(1, got / total)); }
  if (got < total) throw new Error('short file');
  // unpack: planar u16 position, u8 log scale, u8 quaternion xyz, u8 rgba
  const u16 = new Uint16Array(raw.buffer, 0, N * 3), sc = raw.subarray(N * 6), ro = raw.subarray(N * 9), co = raw.subarray(N * 12);
  const H = Math.ceil(N / TEX), A = new Float32Array(TEX * H * 4), AU = new Uint32Array(A.buffer), BB = new Float32Array(TEX * H * 4), CC = new Float32Array(TEX * H * 2), pos = new Float32Array(N * 3);
  const ex = new Float32Array(256).map((_, i) => Math.exp(2 * (META.s0 + (META.s1 - META.s0) * i / 255)));
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < 3; k++) pos[i * 3 + k] = A[i * 4 + k] = META.lo[k] + (META.hi[k] - META.lo[k]) * u16[k * N + i] / 65535;
    AU[i * 4 + 3] = co[i] | co[N + i] << 8 | co[2 * N + i] << 16 | co[3 * N + i] << 24;
    const x = ro[i] / 127.5 - 1, y = ro[N + i] / 127.5 - 1, z = ro[2 * N + i] / 127.5 - 1, w = Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z));
    const R = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
    const a = ex[sc[i]], b = ex[sc[N + i]], c = ex[sc[2 * N + i]], S = (p, q) => R[p * 3] * R[q * 3] * a + R[p * 3 + 1] * R[q * 3 + 1] * b + R[p * 3 + 2] * R[q * 3 + 2] * c;
    BB[i * 4] = S(0, 0); BB[i * 4 + 1] = S(0, 1); BB[i * 4 + 2] = S(0, 2); BB[i * 4 + 3] = S(1, 1); CC[i * 2] = S(1, 2); CC[i * 2 + 1] = S(2, 2);
  }
  const prog = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); gl.attachShader(p, sh); }
    gl.bindAttribLocation(p, 0, 'aQuad'); gl.bindAttribLocation(p, 1, 'aIndex'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); } return { p, u }; };
  const main = prog(VS, FS), card = prog(CVS, CFS);
  const texture = (unit, int, fmt, data) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, int, TEX, H, 0, fmt, gl.FLOAT, data);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); };
  texture(0, gl.RGBA32F, gl.RGBA, A); texture(1, gl.RGBA32F, gl.RGBA, BB); texture(2, gl.RG32F, gl.RG, CC);
  (await pictures).forEach((img, i) => { gl.activeTexture(gl.TEXTURE3 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); });
  const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferData(gl.ARRAY_BUFFER, Uint32Array.from({ length: N }, (_, i) => i), gl.DYNAMIC_DRAW);
  gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_INT, 0, 0); gl.vertexAttribDivisor(1, 1);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);

  const worker = new Worker(URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' })));
  worker.postMessage({ pos });
  let spare = new Uint32Array(N), sorted = null, busy = false, wanted = null, ready;
  const firstSort = new Promise(r => ready = r), view = { az: PHOTO.az, el: PHOTO.el, k: 0, card: 1, flip: 0, tilt: 0, room: 1, emptied: 0, back: 0, fade: 1, zoom: 1, scale: 1, cx: .5, cy: .5, dirty: true };
  worker.onmessage = e => { gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferSubData(gl.ARRAY_BUFFER, 0, e.data); spare = e.data; busy = false; view.dirty = true; ready(); if (wanted) sort(wanted); };
  function sort(f) { if (sorted && f[0] * sorted[0] + f[1] * sorted[1] + f[2] * sorted[2] > .9999) { wanted = null; return; }
    if (busy) { wanted = f; return; } wanted = null; busy = true; sorted = f; worker.postMessage({ f, order: spare }, [spare.buffer]); }
  const ph = look(PHOTO.az * RAD, PHOTO.el * RAD, PHOTO.dist), half = PHOTO.dist * 384 / PHOTO.f, off = [(384 - PHOTO.cx) / PHOTO.f * PHOTO.dist, (384 - PHOTO.cy) / PHOTO.f * PHOTO.dist];
  const c0 = [0, 1, 2].map(i => ph.r[i] * off[0] + ph.dn[i] * off[1] + ph.f[i] * .002);
  sort(ph.f); await firstSort;
  function resize() { const d = Math.min(devicePixelRatio || 1, 2) * view.scale, w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d); if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; view.dirty = true; } }
  view.draw = () => {
    resize(); if (!view.dirty) return; view.dirty = false;
    const W = canvas.width, Hh = canvas.height, c = look(view.az * RAD, view.el * RAD, PHOTO.dist), f = view.size * (canvas.width / canvas.clientWidth) * view.zoom * PHOTO.f / PHOTO.size;
    sort(c.f);
    // pixel → place across the print: pixel rays are linear in (x, y, 1), so both dot products are too
    const px = v => [v[0] * c.r[0] + v[1] * c.r[1] + v[2] * c.r[2], v[0] * c.dn[0] + v[1] * c.dn[1] + v[2] * c.dn[2], v[0] * c.f[0] + v[1] * c.f[1] + v[2] * c.f[2]].reduce((o, d, i) => (i < 2 ? (o[i] = d / f, o[2] -= d / f * (i ? Hh * view.cy : W * view.cx)) : o[2] += d, o), [0, 0, 0]);
    const e0 = c0.map((v, i) => c.eye[i] - v), dr = px(ph.r), dn = px(ph.f), dv = px(ph.dn), er = e0.reduce((a, v, i) => a + v * ph.r[i], 0), en = e0.reduce((a, v, i) => a + v * ph.f[i], 0), ev = e0.reduce((a, v, i) => a + v * ph.dn[i], 0);
    const num = dr.map((v, i) => er * dn[i] - en * v), numV = dv.map((v, i) => ev * dn[i] - en * v), den = dn.map(v => v * half), lens = u => { gl.uniform3fv(u.uNum, num); gl.uniform3fv(u.uDen, den); gl.uniform1f(u.uFlip, view.flip); };
    gl.viewport(0, 0, W, Hh); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (view.card > .003) { gl.useProgram(card.p); const u = card.u;
      gl.uniformMatrix3fv(u.uR, false, c.m); gl.uniform3fv(u.uEye, c.eye); gl.uniform2f(u.uView, W, Hh); gl.uniform2f(u.uCentre, W * view.cx, Hh * view.cy); gl.uniform1f(u.uF, f); gl.uniform1f(u.uA, view.card); lens(u); gl.uniform1i(u.uPhoto, 3); gl.uniform1i(u.uEmpty, 4); gl.uniform1f(u.uEmptied, view.emptied); gl.uniform1f(u.uTilt, view.tilt);
      gl.disableVertexAttribArray(1);
      for (const s of [1, 0]) { const g = s ? 1.25 : 1, e = 1 / (1 + view.back); gl.uniform1f(u.uShadow, s); gl.uniform3fv(u.uC0, c0.map((v, i) => v + ph.f[i] * .12 * view.back + (s ? ph.dn[i] * .03 : 0))); gl.uniform3fv(u.uCx, ph.r.map(v => v * half * g * e)); gl.uniform3fv(u.uCy, ph.dn.map(v => v * half * g * e)); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    }
    gl.useProgram(main.p); const u = main.u; gl.enableVertexAttribArray(1);
    gl.uniform1i(u.uA, 0); gl.uniform1i(u.uB, 1); gl.uniform1i(u.uC, 2); gl.uniformMatrix3fv(u.uR, false, c.m); gl.uniform3fv(u.uEye, c.eye); gl.uniform3fv(u.uPhotoEye, ph.eye); gl.uniform3fv(u.uPhotoFwd, ph.f);
    gl.uniform2f(u.uView, W, Hh); gl.uniform2f(u.uCentre, W * view.cx, Hh * view.cy); gl.uniform1f(u.uF, f); gl.uniform1f(u.uK, view.k); gl.uniform1f(u.uDist, PHOTO.dist); gl.uniform1f(u.uFade, view.fade); gl.uniform3fv(u.uNumV, numV); gl.uniform1f(u.uRoom, view.room * .992); lens(u);
    if (Math.abs(view.flip) > .001) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, N);
  };
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); view.lost = true; });
  view.PHOTO = PHOTO; return view;
};
})();
