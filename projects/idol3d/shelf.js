/* The model on the project shelf is a lenticular card. Tilted, the strips behind its lenses turn from the photo into the
   scooter, but only inside the card, as if through a window. Taken out (a second click), the scooter leaves the card,
   comes towards the viewer and can be turned all the way round; the card keeps its empty outline until it goes back. */
const LENSES = 30, TIP = 21 * Math.PI / 180, RAD = 180 / Math.PI, POP = 1.15, BACK = .95;   // seconds
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), ramp = (a, b, v) => { v = clamp((v - a) / (b - a)); return v * v * (3 - 2 * v); };
const over = t => { t = clamp(t) - 1; return 1 + 2.2 * t * t * t + 1.2 * t * t; };   // arrives a little past its place, then settles

export default async function lenticular({ THREE, model, maxAnisotropy = 1 }) {
  const mesh = {}; model.updateMatrixWorld(true);
  model.traverse(o => { if (o.isMesh) mesh[[].concat(o.material)[0].name] = o; });
  const print = mesh.Photo, body = mesh.Paint; if (!print || !body) return null;
  const [photo, empty] = await Promise.all(['photo', 'empty'].map(async n => {
    const t = await new THREE.TextureLoader().loadAsync(new URL(`assets/${n}.webp`, import.meta.url).href);
    t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAnisotropy; return t;
  }));

  // the plane of the print in the model's own space: centre, half size, directions across, down and towards the viewer
  const V = THREE.Vector3, toModel = o => model.matrixWorld.clone().invert().multiply(o.matrixWorld), relP = toModel(print), relB = toModel(body), relO = toModel(body.parent).invert();
  const pos = print.geometry.attributes.position, uv = print.geometry.attributes.uv, at = i => new V().fromBufferAttribute(pos, i).applyMatrix4(relP);
  const ids = [...Array(pos.count).keys()], pick = f => at(ids.reduce((a, b) => f(uv.getX(b), uv.getY(b)) < f(uv.getX(a), uv.getY(a)) ? b : a));
  const tl = pick((x, y) => x + y), tr = pick((x, y) => -x + y), bl = pick((x, y) => x - y);
  const across = tr.clone().sub(tl), half = across.length() / 2, right = across.normalize(), down = bl.clone().sub(tl), tall = down.length() / 2, centre = tr.clone().add(bl).multiplyScalar(.5); down.normalize();
  const normal = right.clone().cross(down).normalize(); if (normal.z < 0) normal.negate();
  body.geometry.computeBoundingBox(); const pivot = body.geometry.boundingBox.getCenter(new V()).applyMatrix4(relB);
  body.matrixAutoUpdate = false; body.frustumCulled = false;

  const u = { lCam: { value: new V() }, lC: { value: centre }, lR: { value: right }, lD: { value: down }, lN: { value: normal }, lSize: { value: new THREE.Vector2(half, tall) }, lFlip: { value: 0 }, lK: { value: 0 }, lTilt: { value: 0 }, lOut: { value: 0 }, lPhoto: { value: photo }, lEmpty: { value: empty } };
  const GLSL = `
uniform vec3 lCam, lC, lR, lD, lN; uniform vec2 lSize; uniform float lFlip, lTilt, lOut; varying vec3 vL;
vec2 onCard() { vec3 d = vL - lCam, h = lCam + d * (dot(lC - lCam, lN) / dot(d, lN)) - lC; return vec2(dot(h, lR), dot(h, lD)) / lSize; }
float lens3d(float x) { if (lFlip > .999) return 1.; if (lFlip < .001) return 0.;
  float m = clamp(lFlip * 1.7 - .35 + .35 * x, 0., 1.), s = fract(x * ${LENSES / 2}.); return m <= 0. ? 0. : smoothstep(-.08, .08, m * 1.16 - .08 - s); }`;
  const patch = (o, rel, key, vertex, fragment) => {
    const m = o.material;
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u, { lRel: { value: rel }, lInv: { value: rel.clone().invert() } });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 lRel, lInv; uniform vec3 lC, lN; uniform float lK; varying vec3 vL;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vL = (lRel * vec4(transformed, 1.)).xyz;' + vertex);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + GLSL + (key === 'print' ? '\nuniform sampler2D lPhoto, lEmpty;' : '')).replace('#include <map_fragment>', '#include <map_fragment>\n' + fragment)
        .replace('#include <color_fragment>', '#include <color_fragment>' + (key === 'body' ? '\n  totalEmissiveRadiance += diffuseColor.rgb * .17;' : ''));
    };
    m.customProgramCacheKey = () => 'lenticular-' + key; m.needsUpdate = true;
  };
  patch(print, relP, 'print', '', `
  float lx = dot(vL - lC, lR) / lSize.x, seam = abs(fract(lx * ${LENSES / 2}.) * 2. - 1.);
  diffuseColor.rgb = mix(mix(texture2D(lPhoto, vMapUv).rgb, diffuseColor.rgb, lens3d(lx)), texture2D(lEmpty, vMapUv).rgb, lOut);
  float band = lx - lTilt * 4.; diffuseColor.rgb = diffuseColor.rgb * (1. - .14 * pow(seam, 5.)) + .16 * (1. - seam) * exp(-band * band * 8.);
  totalEmissiveRadiance += diffuseColor.rgb * .17;   // a small picture light, so the colours hold in the evening`);
  patch(body, relB, 'body', `
 float depth = dot(vL - lC, lN); vL += lN * (depth * lK + .0012 - depth); transformed = (lInv * vec4(vL, 1.)).xyz;`,
  'if (lOut < .02) { vec2 h = onCard(); if (max(abs(h.x), abs(h.y)) > .995 || lens3d(h.x) < .5) discard; }');

  let yaw = 0, t = 0, o = 0; const T = new THREE.Matrix4(), M = new THREE.Matrix4(), place = new V(), up = new V(0, 1, 0);
  // look: -1..1 while someone steers the card, null when nobody does; sway: tip gently by itself; out: taken out of the card, turned by spin
  return (dt, camera, { look = null, sway = false, still = false, out = false, spin = 0 } = {}) => {
    o = still ? +out : clamp(o + (out ? dt / POP : -dt / BACK));
    let to = 0;
    if (out || o > 0) { t = 0; to = 0; }
    else if (look !== null) { to = -look * TIP; t = 0; }
    else if (sway && !still) { t += dt; to = Math.sin(t * 1.15) * TIP * .92; }
    yaw += (to - yaw) * (still ? 1 : 1 - Math.exp(-dt * (look === null && !o ? 3 : 9))); model.rotation.y = yaw; model.updateMatrixWorld(true);
    const c = u.lCam.value; camera.getWorldPosition(c); model.worldToLocal(c);
    const d = place.copy(c).sub(centre), a = Math.atan2(d.dot(right), d.dot(normal)), f = clamp((a * RAD - 8) / 12), g = Math.max(f, clamp(o / .2));
    u.lTilt.value = a; u.lFlip.value = g; u.lK.value = Math.max(f * f * (3 - 2 * f), ramp(0, .3, o)); u.lOut.value = ramp(.1, .4, o); body.visible = g > .001;
    if (o > 0) {   // out of the card: a third of the way to the eye, turning on its own axis
      const go = out ? over((o - .06) / .94) : ramp(.06, 1, o), near = place.copy(c).sub(pivot).multiplyScalar(.42 * go).add(pivot), size = 1 - .22 * go;
      M.makeTranslation(near.x, near.y, near.z).multiply(T.makeRotationAxis(up, (spin - .55) * go)).multiply(T.makeScale(size, size, size)).multiply(T.makeTranslation(-pivot.x, -pivot.y, -pivot.z));
      body.matrix.copy(relO).multiply(M).multiply(relB);
    } else body.matrix.copy(relO).multiply(relB);
    body.matrixWorldNeedsUpdate = true; body.updateMatrixWorld(true);
    return o;
  };
}
