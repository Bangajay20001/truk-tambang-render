import * as THREE from './lib/three.module.js';
import * as T from './toon.js';
import * as P from './paint.js';
import { SHOTS, TOTAL, shotAt, camAt, dofAt, LIGHTS, lightFor, actorsAt, worldAt, fxAt, truckAt, groundY, ramp, smooth } from './story.js';

const W = 1080, H = 1920;
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, W / H, 0.08, 1500);
const rx = (a) => a * Math.PI / 180;

// ---------- materials ----------
const grad = (() => { const d = new Uint8Array([90, 90, 90, 255, 255, 255, 255, 255]); const t = new THREE.DataTexture(d, 2, 1); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
const toon = (opts) => new THREE.MeshToonMaterial({ gradientMap: grad, ...opts });
const texM = (c, rx_ = 1, ry_ = 1, color = '#ffffff') => toon({ map: P.tex(c, rx_, ry_), color });
const M = {
  plank: texM(P.planks(1), 1, 6), beam: texM(P.beam(2), 1, 2), beamDark: texM(P.beam(3, [28, 36, 30]), 1, 2),
  rot: texM(P.rotten(4), 1, 1), rotB: texM(P.rotten(14), 1, 1),
  stone: texM(P.stone(4), 1, 1), stoneMoss: texM(P.mossy(P.stone(4), 5, 1.2), 1, 1),
  grass: texM(P.grass(6), 40, 40), dirt: texM(P.dirt(7), 6, 30), plaster: texM(P.plaster(8), 1, 1), plaster2: texM(P.plaster(18, 28), 1, 1),
  roof: texM(P.roof(9), 2, 2), marble: texM(P.marble(10), 1, 1), marbleTop: toon({ color: '#ece2cf' }),
  trunk: toon({ color: '#6a4a32' }), cypress: toon({ color: '#3f6b36' }), pine: toon({ color: '#5c8a3c' }), bush: toon({ color: '#6c9a42' }),
  hill: toon({ color: '#7aa64c' }), hillFar: toon({ color: '#86ad60' }), mount: toon({ color: '#8fa7b8' }), snow: toon({ color: '#f4f6fa' }),
  iron: toon({ color: '#5c5a57' }), bronze: toon({ color: '#b08a4a' }), wood: toon({ color: '#7a5434' }), door: toon({ color: '#5a3a24' }),
  window: toon({ color: '#2b2430' }), red: toon({ color: '#b8282b' }),
};
M.banner = new THREE.MeshToonMaterial({ gradientMap: grad, map: P.tex(P.banner()), alphaTest: 0.5, side: THREE.DoubleSide });
// helmet
const helmetIn = P.tex(P.helmetInside()); helmetIn.wrapS = helmetIn.wrapT = THREE.ClampToEdgeWrapping;
M.helmIn = new THREE.MeshToonMaterial({ gradientMap: grad, map: helmetIn, side: THREE.BackSide });
M.helmOut = toon({ color: '#8f8a7e' });

// ---------- ink / normal-depth contract ----------
const NOINK = 'noink'; // userData flag: never outlined (cards, fx, water handled specially)
const ndMat = new THREE.ShaderMaterial({
  vertexShader: `varying vec3 vN; varying float vD; void main(){ vN = normalize(normalMatrix*normal); vec4 mv = modelViewMatrix*vec4(position,1.); vD = -mv.z; gl_Position = projectionMatrix*mv; }`,
  fragmentShader: `varying vec3 vN; varying float vD; void main(){ vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n; gl_FragColor = vec4(n*.5+.5, vD); }`,
  side: THREE.DoubleSide,
});
const cardNd = (map) => new THREE.ShaderMaterial({
  uniforms: { map: { value: map } },
  vertexShader: `varying vec2 vUv; varying float vD; void main(){ vUv=uv; vec4 mv = modelViewMatrix*vec4(position,1.); vD=-mv.z; gl_Position=projectionMatrix*mv; }`,
  fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying float vD; void main(){ if(texture2D(map,vUv).a<.5) discard; gl_FragColor=vec4(0.,0.,0.,vD); }`,
  side: THREE.DoubleSide,
});
const waterNd = new THREE.ShaderMaterial({
  vertexShader: `varying float vD; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vD=-mv.z; gl_Position=projectionMatrix*mv; }`,
  fragmentShader: `varying float vD; void main(){ gl_FragColor=vec4(.5,1.,.5,vD); }`,
});

// ---------- helpers ----------
const add = (geo, mat, x = 0, y = 0, z = 0, parent = scene, opts = {}) => {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = opts.cast ?? true; m.receiveShadow = true; parent.add(m); return m;
};
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const uvScale = (geo, su, sv) => { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return geo; };
/** box with world-scaled UVs per face (texel density 1 tile per `t` metres) */
const tbox = (w, h, d, t = 2) => {
  const g = box(w, h, d), uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] / t, uv.getY(i) * dims[f][1] / t); }
  return g;
};

// ---------- sky ----------
const skyU = { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3() }, sunCol: { value: new THREE.Color() }, sunSize: { value: 0 } };
const sky = new THREE.Mesh(new THREE.SphereGeometry(1200, 32, 16), new THREE.ShaderMaterial({
  uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform vec3 top, hor, sunDir, sunCol; uniform float sunSize; varying vec3 vP;
    void main(){ float h = clamp(vP.y,0.,1.); vec3 c = mix(hor, top, pow(h, .4)); if(vP.y<0.) c = hor;
      float s = dot(normalize(vP), normalize(sunDir)); c += sunCol * (smoothstep(1.-sunSize, 1.-sunSize*.6, s) + .35*pow(max(s,0.), 24.)*step(.001,sunSize));
      gl_FragColor = vec4(c,1.); }`,
}));
sky.userData.sky = true; scene.add(sky);

// ---------- lights ----------
const hemi = new THREE.HemisphereLight('#ffffff', '#ffffff', 1); scene.add(hemi);
const sun = new THREE.DirectionalLight('#ffffff', 2); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 2;
scene.add(sun); scene.add(sun.target);
scene.fog = new THREE.Fog('#ffffff', 40, 600);

// ---------- world: tambang pasir mini ----------
const DECK = 0;
const world = new THREE.Group(); scene.add(world);
const waterU = { t: { value: 0 }, deep: { value: new THREE.Color('#1f7fa8') }, shal: { value: new THREE.Color('#54c2e0') }, glint: { value: new THREE.Color('#ffffff') } };
const C = (h) => toon({ color: h });
const lerp = (a, b, t) => a + (b - a) * t;
const sandMat = texM(P.dirt(21), 8, 8); sandMat.color.set('#e8c88a');
const dirtMat = texM(P.dirt(7), 10, 3); dirtMat.color.set('#dbb57e');
const mudMat = texM(P.dirt(31), 6, 3); mudMat.color.set('#a07a4a');
const grassMat = texM(P.grass(6), 46, 46);

// tanah dasar rumput
const ground = add(new THREE.PlaneGeometry(340, 340), grassMat, 0, -0.04, 0, world, { cast: false }); ground.rotation.x = -Math.PI / 2;
// area tambang pasir (tanah kuning luas di belakang jalan)
const pit = add(new THREE.PlaneGeometry(46, 26), sandMat, 0, -0.015, -7, world, { cast: false }); pit.rotation.x = -Math.PI / 2;
// jalan tanah datar x -22..6.5
const road = add(new THREE.PlaneGeometry(29, 4.6), dirtMat, -7.75, 0.0, 0, world, { cast: false }); road.rotation.x = -Math.PI / 2;
// bekas ban
for (const tz of [-0.85, 0.85]) { const t = add(new THREE.PlaneGeometry(29, 0.55), mudMat, -7.75, 0.012, tz, world, { cast: false }); t.rotation.x = -Math.PI / 2; }
// tanjakan lumpur: wedge x 6.5..12.5 naik 1.9, plateau 12.5..20
const wedge = (() => {
  const g = new THREE.BufferGeometry();
  const x0 = 6.5, x1 = 12.5, h = 1.9, z0 = -3.4, z1 = 3.4;
  const v = new Float32Array([
    x0,0,z0, x1,h,z0, x1,h,z1,  x0,0,z0, x1,h,z1, x0,0,z1,        // permukaan miring
    x0,0,z1, x1,h,z1, x1,0,z1,  x0,0,z1, x1,0,z1, x0,0,z1,        // sisi depan (degenerate ok diganti di bawah)
  ]);
  // bangun manual yang benar: miring + sisi z1 + sisi z0 + belakang
  const verts = [
    // miring (atas)
    x0,0,z0, x1,h,z1, x1,h,z0,  x0,0,z0, x0,0,z1, x1,h,z1,
    // sisi depan z=z1
    x0,0,z1, x1,0,z1, x1,h,z1,
    // sisi belakang z=z0
    x0,0,z0, x1,h,z0, x1,0,z0,
    // dinding belakang x=x1
    x1,0,z0, x1,h,z1, x1,0,z1,  x1,0,z0, x1,h,z0, x1,h,z1,
  ];
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  const uv = new Float32Array(verts.length / 3 * 2);
  for (let i = 0; i < verts.length / 3; i++) { uv[i*2] = verts[i*3] * 0.35; uv[i*2+1] = verts[i*3+2] * 0.35; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mudMat); m.castShadow = true; m.receiveShadow = true; world.add(m); return m;
})();
add(tbox(8.5, 1.9, 6.8, 2), sandMat, 16.4, 0.95, 0, world); // plateau
// permukaan jalan di tanjakan + plateau (strip lebih terang mengikuti kemiringan)
const rampRoad = add(new THREE.PlaneGeometry(6.35, 4.6), dirtMat, 9.5, 0.97, 0, world, { cast: false });
rampRoad.rotation.order = 'ZYX'; rampRoad.rotation.x = -Math.PI / 2; rampRoad.rotation.z = Math.atan2(1.9, 6);
const platRoad = add(new THREE.PlaneGeometry(8.5, 4.6), dirtMat, 16.4, 1.915, 0, world, { cast: false }); platRoad.rotation.x = -Math.PI / 2;
// genangan lumpur di tanjakan
for (const [px, pz, s] of [[8.2, 1.4, 1.1], [10.4, -1.5, 1.3], [11.6, 1.2, 0.9]]) {
  const p = add(new THREE.CircleGeometry(s, 18), C('#6a4a28'), px, groundY(px) + 0.03, pz, world, { cast: false });
  p.rotation.order = 'ZYX'; p.rotation.x = -Math.PI / 2; p.rotation.z = Math.atan2(1.9, 6); p.scale.y = 0.55;
}
// sungai melintang x 1.4..3.8
const river = add(new THREE.PlaneGeometry(2.6, 60), C('#2fa8d8'), 2.6, 0.07, 0, world, { cast: false }); river.rotation.x = -Math.PI / 2;
const river2 = add(new THREE.PlaneGeometry(1.7, 60), C('#63c8ec'), 2.6, 0.085, 0, world, { cast: false }); river2.rotation.x = -Math.PI / 2;
for (const bx of [1.15, 4.05]) { const bank = add(new THREE.PlaneGeometry(0.9, 60), sandMat, bx, 0.03, 0, world, { cast: false }); bank.rotation.x = -Math.PI / 2; }
// riak sungai (garis putih bergerak)
const ripples = [];
for (let i = 0; i < 16; i++) {
  const r = add(new THREE.PlaneGeometry(0.5 + (i % 3) * 0.25, 0.07), new THREE.MeshBasicMaterial({ color: '#eaf8ff', transparent: true, opacity: 0.75 }), 1.7 + (i % 4) * 0.55, 0.1, -14 + i * 1.8, world, { cast: false });
  r.rotation.x = -Math.PI / 2; r.userData.ndSkip = true; ripples.push(r);
}
// batu-batu
const rockMat = texM(P.stone(4), 1, 1);
const rr = P.rng(7);
for (let i = 0; i < 26; i++) {
  const x = -20 + rr() * 42, z = rr() < 0.65 ? -(3.2 + rr() * 7) : (3.5 + rr() * 1.6);
  if (x > 0.8 && x < 4.4) continue;
  const rock = add(new THREE.DodecahedronGeometry(0.22 + rr() * 0.4, 0), rockMat, x, groundY(Math.min(x, 12.5)) * (Math.abs(z) < 4.6 ? 1 : 0) + 0.14, z, world);
  rock.rotation.set(rr() * 3, rr() * 3, rr() * 3); rock.scale.y = 0.7;
}
for (const [x, z, s] of [[1.0, 2.9, 0.5], [4.3, -3.0, 0.6], [4.2, 3.4, 0.4], [1.1, -3.4, 0.45]]) {
  const rock = add(new THREE.DodecahedronGeometry(s, 0), rockMat, x, 0.18, z, world); rock.scale.y = 0.72;
}
// tumpukan pasir tambang (kerucut) di belakang
const sandPile = (x, z, r, h, parent = world) => {
  const p = add(new THREE.ConeGeometry(r, h, 22), sandMat, x, h / 2 - 0.03, z, parent);
  return p;
};
sandPile(-15.5, -6.5, 3.4, 2.6); sandPile(-11.8, -8.2, 2.6, 2.0); sandPile(-17.5, -3.4, 2.2, 1.7);
sandPile(6.2, -6.8, 2.8, 2.1); sandPile(-4.5, -7.5, 3.0, 2.3); sandPile(13.5, -6.4, 2.4, 1.8);
// dinding galian bertingkat di belakang pit
for (let i = 0; i < 3; i++) add(tbox(30 - i * 4, 1.1, 2.2, 2), i % 2 ? mudMat : sandMat, -6, 0.55 + i * 1.05, -11.5 - i * 1.9, world);
// pohon pinus + pohon bulat
const pine = (x, z, s = 1) => {
  const g = new THREE.Group(); g.position.set(x, Math.abs(z) < 4.6 ? groundY(x) : 0, z); g.scale.setScalar(s); world.add(g);
  add(new THREE.CylinderGeometry(0.14, 0.2, 1.1, 8), M.trunk, 0, 0.55, 0, g);
  add(new THREE.ConeGeometry(1.05, 1.9, 12), C('#2e7d46'), 0, 1.95, 0, g);
  add(new THREE.ConeGeometry(0.78, 1.5, 12), C('#37995a'), 0, 2.95, 0, g);
  add(new THREE.ConeGeometry(0.5, 1.1, 12), C('#43b06a'), 0, 3.8, 0, g);
  return g;
};
const roundTree = (x, z, s = 1) => {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s); world.add(g);
  const tr = add(new THREE.CylinderGeometry(0.18, 0.3, 2.2, 9), M.trunk, 0, 1.1, 0, g); tr.rotation.z = 0.06;
  for (let i = 0; i < 5; i++) { const a = i / 5 * 6.28; const c = add(new THREE.SphereGeometry(1.05, 12, 9), i % 2 ? C('#4da34f') : C('#5cb85e'), Math.cos(a) * 0.85, 2.9 + (i % 3) * 0.45, Math.sin(a) * 0.85, g); c.scale.y = 0.8; }
  return g;
};
pine(-19, -5, 1.3); pine(-8.5, -10.5, 1.5); pine(0.5, -9.5, 1.2); pine(8.8, -8.5, 1.4); pine(18.5, -5.5, 1.25);
pine(-21, 4.5, 1.1); pine(22, 4.5, 1.2);
roundTree(-6.5, -8.8, 1.15); roundTree(3.8, -9.2, 1.05); roundTree(19.5, -7.8, 1.2); roundTree(-20.5, -1, 1.3); roundTree(21, -2, 1.25);
// semak + bunga kecil
for (let i = 0; i < 30; i++) {
  const x = -21 + rr() * 44, z = rr() < 0.72 ? -(3.4 + rr() * 6) : (3.6 + rr() * 1.1);
  if (x > 0.6 && x < 4.6 && Math.abs(z) < 5) continue;
  const b = add(new THREE.SphereGeometry(0.34 + rr() * 0.38, 10, 8), i % 3 ? C('#57a84e') : C('#6cbf5e'), x, 0.3, z, world); b.scale.y = 0.85;
}
// bukit jauh
for (let i = 0; i < 10; i++) {
  const a = Math.PI * (0.75 + i * 0.16), d = 95 + (i % 3) * 28;
  const h = add(new THREE.SphereGeometry(30 + (i % 4) * 9, 18, 10), i % 2 ? C('#6fae5e') : C('#7fbc6a'), Math.cos(a) * d, -9, Math.sin(a) * d - 18, world, { cast: false });
  h.scale.y = 0.4 + (i % 3) * 0.09;
}
// kerucut lalu lintas oranye
const cone = (x, z) => {
  const g = new THREE.Group(); g.position.set(x, groundY(x), z); world.add(g);
  add(box(0.44, 0.07, 0.44), C('#e85d1a'), 0, 0.035, 0, g);
  add(new THREE.ConeGeometry(0.24, 0.62, 14), C('#ff7a26'), 0, 0.38, 0, g);
  add(new THREE.CylinderGeometry(0.155, 0.19, 0.15, 14), C('#ffffff'), 0, 0.38, 0, g);
};
cone(-8.2, 2.9); cone(-2.5, -2.9); cone(0.6, 2.9); cone(5.2, -2.9); cone(7.4, 2.9); cone(13.4, 2.9);
// papan nama tambang
{
  const g = new THREE.Group(); g.position.set(-18.1, 0, -2.4); g.rotation.y = 0.18; world.add(g);
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.07, 0.07, 2.0, 8), M.wood, s * 1.15, 1.0, 0, g);
  const c = document.createElement('canvas'); c.width = 1024; c.height = 320; const g2 = c.getContext('2d');
  g2.fillStyle = '#ffb703'; g2.fillRect(0, 0, 1024, 320); g2.strokeStyle = '#7a4a12'; g2.lineWidth = 26; g2.strokeRect(14, 14, 996, 292);
  g2.fillStyle = '#5a3208'; g2.font = '900 118px Arial'; g2.textAlign = 'center'; g2.fillText('TAMBANG', 512, 138); g2.fillText('PASIR', 512, 268);
  const signTex = P.tex(c); signTex.wrapS = signTex.wrapT = THREE.ClampToEdgeWrapping;
  add(box(2.9, 0.92, 0.1), new THREE.MeshToonMaterial({ gradientMap: grad, map: signTex }), 0, 1.95, 0, g);
}
// ---------- kendaraan ----------
const tyreMat = C('#26262b'), hubMat = C('#f2f2f2'), glassMat = C('#9fdcf2'), darkMat = C('#33333a');
const wheel = (r, w) => {
  const g = new THREE.Group();
  const t = add(new THREE.CylinderGeometry(r, r, w, 22), tyreMat, 0, 0, 0, g); t.rotation.x = Math.PI / 2;
  for (let i = 0; i < 10; i++) { const a = i / 10 * 6.28; const lug = add(box(r * 0.34, r * 0.2, w + 0.03), tyreMat, Math.cos(a) * r * 0.97, Math.sin(a) * r * 0.97, 0, g); lug.rotation.z = a; }
  const hub = add(new THREE.CylinderGeometry(r * 0.48, r * 0.48, w + 0.05, 18), hubMat, 0, 0, 0, g); hub.rotation.x = Math.PI / 2;
  const cap = add(new THREE.CylinderGeometry(r * 0.2, r * 0.2, w + 0.1, 12), C('#ffb703'), 0, 0, 0, g); cap.rotation.x = Math.PI / 2;
  return g;
};
// dump truck menghadap +X; roda menyentuh tanah lokal y=0
function dumpTruck(bodyCol, bedCol) {
  const g = new THREE.Group();
  const body = C(bodyCol), bedM = C(bedCol);
  add(tbox(4.5, 0.32, 1.9, 1), darkMat, 0, 0.78, 0, g);                    // sasis
  // kabin depan
  add(tbox(1.35, 1.15, 1.95, 1), body, 1.55, 1.52, 0, g);
  add(tbox(1.15, 0.72, 1.8, 1), body, 1.62, 2.42, 0, g);
  const shield = add(box(0.08, 0.62, 1.55), glassMat, 2.22, 2.44, 0, g); shield.rotation.z = -0.16;
  for (const s of [-1, 1]) {
    add(box(0.85, 0.55, 0.06), glassMat, 1.62, 2.46, s * 0.92, g);
    add(box(0.1, 0.34, 0.3), darkMat, 2.28, 1.28, s * 0.72, g);            // lampu
    const lamp = add(new THREE.SphereGeometry(0.13, 12, 9), toon({ color: '#fff3b0', emissive: '#ffcf4a', emissiveIntensity: 0.7 }), 2.34, 1.28, s * 0.72, g, { cast: false });
    add(box(0.5, 0.09, 0.34), darkMat, 1.55, 0.98, s * 1.02, g);           // pijakan
    const mir = add(box(0.07, 0.42, 0.24), darkMat, 2.14, 2.35, s * 1.12, g);
  }
  add(tbox(0.34, 0.42, 1.98, 1), C('#e8e8e8'), 2.3, 0.92, 0, g);           // bemper
  add(box(0.07, 0.4, 1.15), darkMat, 2.28, 1.42, 0, g);                    // grill
  const stack = add(new THREE.CylinderGeometry(0.09, 0.09, 1.5, 10), C('#b9bec6'), 0.82, 2.2, -0.88, g); // knalpot
  // bak dump (pivot di belakang)
  const bed = new THREE.Group(); bed.position.set(-2.05, 1.28, 0); g.add(bed);
  add(tbox(2.95, 0.16, 2.05, 1), bedM, 1.42, 0.08, 0, bed);
  for (const s of [-1, 1]) {
    add(tbox(2.95, 0.95, 0.13, 1), bedM, 1.42, 0.6, s * 0.98, bed);
    for (let i = 0; i < 4; i++) add(box(0.14, 0.95, 0.07), darkMat, 0.35 + i * 0.72, 0.6, s * 1.06, bed);
  }
  add(tbox(0.13, 1.1, 2.05, 1), bedM, 2.86, 0.68, 0, bed);                 // dinding depan bak
  add(tbox(0.13, 0.95, 2.05, 1), bedM, -0.02, 0.6, 0, bed);                // pintu belakang
  const load = add(new THREE.ConeGeometry(1.28, 0.85, 18), sandMat, 1.35, 0.95, 0, bed);
  load.scale.set(1.12, 0.001, 0.72);
  // roda: depan 1 poros, belakang 2 poros
  const wheels = [];
  for (const [wx, wr] of [[1.62, 0.52], [-0.85, 0.56], [-1.78, 0.56]]) for (const s of [-1, 1]) {
    const w = wheel(wr, 0.42); w.position.set(wx, wr, s * 0.92); g.add(w); wheels.push(w);
  }
  for (const s of [-1, 1]) add(box(1.15, 0.34, 0.1), body, 1.62, 1.12, s * 0.99, g); // spakbor depan
  return { g, bed, load, wheels };
}
const truck = dumpTruck('#22b573', '#ffb703'); world.add(truck.g);
const truck2 = dumpTruck('#ff7a26', '#2fa8d8'); truck2.g.position.set(17.6, 1.9, -3.6); truck2.g.rotation.y = Math.PI + 0.12; world.add(truck2.g);
truck2.load.scale.set(1.12, 0.9, 0.72);
// ekskavator kuning di pit, menghadap jalan (+Z)
function excavator() {
  const g = new THREE.Group();
  const yel = C('#ffc21a'), yelD = C('#e8a50c');
  for (const s of [-1, 1]) {
    add(tbox(2.9, 0.62, 0.72, 1), darkMat, 0, 0.34, s * 0.85, g);
    for (let i = 0; i < 7; i++) add(box(0.3, 0.68, 0.76), C('#3d3d46'), -1.25 + i * 0.42, 0.34, s * 0.85, g);
    for (const wx of [-1.15, 1.15]) { const w = add(new THREE.CylinderGeometry(0.3, 0.3, 0.76, 16), C('#55555f'), wx, 0.34, s * 0.85, g); w.rotation.x = Math.PI / 2; }
  }
  add(tbox(2.2, 0.3, 1.9, 1), darkMat, 0, 0.8, 0, g);
  const slew = new THREE.Group(); slew.position.set(0, 0.95, 0); g.add(slew);
  add(tbox(2.5, 0.95, 1.95, 1), yel, -0.25, 0.55, 0, slew);
  add(tbox(1.05, 1.15, 0.95, 1), yelD, 0.55, 1.45, -0.45, slew);            // kabin operator
  add(box(0.8, 0.8, 0.06), glassMat, 0.55, 1.55, -0.95, slew);
  add(box(0.06, 0.8, 0.7), glassMat, 1.1, 1.55, -0.45, slew);
  add(tbox(0.7, 0.9, 1.8, 1), yelD, -1.55, 0.55, 0, slew);                  // pemberat belakang
  const boom = new THREE.Group(); boom.position.set(0.95, 1.05, 0.28); slew.add(boom);
  const boomArm = add(tbox(3.1, 0.52, 0.42, 1), yel, 1.45, 0, 0, boom);
  const stick = new THREE.Group(); stick.position.set(2.95, 0, 0); boom.add(stick);
  add(tbox(2.5, 0.38, 0.32, 1), yelD, 1.15, 0, 0, stick);
  const bucketG = new THREE.Group(); bucketG.position.set(2.35, 0, 0); stick.add(bucketG);
  const bk = add(tbox(0.95, 0.85, 1.05, 1), C('#4a4a54'), 0.28, -0.32, 0, bucketG); bk.rotation.z = 0.5;
  for (let i = 0; i < 4; i++) { const tooth = add(new THREE.ConeGeometry(0.09, 0.34, 8), C('#8a8f98'), 0.72, -0.78, -0.38 + i * 0.25, bucketG); tooth.rotation.z = 2.5; }
  const bucketSand = add(new THREE.SphereGeometry(0.52, 14, 10), sandMat, 0.22, -0.05, 0, bucketG);
  bucketSand.scale.set(1, 0.62, 0.95); bucketSand.visible = false;
  return { g, slew, boom, stick, bucketG, bucketSand };
}
const exca = excavator(); exca.g.position.set(-14.7, 0, -3.7); world.add(exca.g);
// bulldozer di plateau
function bulldozer() {
  const g = new THREE.Group(); const yel = C('#ffc21a');
  for (const s of [-1, 1]) {
    add(tbox(2.7, 0.66, 0.66, 1), darkMat, 0, 0.36, s * 0.8, g);
    for (let i = 0; i < 6; i++) add(box(0.32, 0.72, 0.7), C('#3d3d46'), -1.1 + i * 0.44, 0.36, s * 0.8, g);
  }
  add(tbox(2.1, 0.85, 1.7, 1), yel, -0.15, 1.1, 0, g);
  add(tbox(1.15, 1.05, 1.35, 1), C('#e8a50c'), -0.55, 2.0, 0, g);
  add(box(0.06, 0.72, 1.1), glassMat, 0.05, 2.05, 0, g);
  for (const s of [-1, 1]) add(box(0.85, 0.72, 0.06), glassMat, -0.55, 2.05, s * 0.7, g);
  add(new THREE.CylinderGeometry(0.08, 0.08, 0.9, 10), darkMat, 0.55, 1.95, -0.5, g);
  const blade = add(tbox(0.22, 1.05, 3.0, 1), C('#8a8f98'), 1.95, 0.62, 0, g); blade.rotation.z = -0.18;
  for (const s of [-1, 1]) { const arm = add(box(1.5, 0.2, 0.2), yel, 1.15, 0.75, s * 0.85, g); arm.rotation.z = -0.1; }
  return g;
}
const dozer = bulldozer(); dozer.position.set(15.6, 1.9, -4.4); dozer.rotation.y = 2.5; world.add(dozer);
// tumpukan hasil dump (tumbuh saat dump)
const dumpPile = sandPile(11.35, 0, 1.55, 1.35); dumpPile.position.y = 1.9 + 0.02; dumpPile.scale.set(0.001, 0.001, 0.001);
// partikel: debu, cipratan, pasir jatuh
const mkParticles = (n, col, size, op) => {
  const arr = [];
  for (let i = 0; i < n; i++) {
    const m = add(new THREE.SphereGeometry(size, 8, 6), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op }), 0, -10, 0, world, { cast: false });
    m.userData.ndSkip = true; arr.push(m);
  }
  return arr;
};
const dust = mkParticles(26, '#d9bd8f', 0.17, 0.5);
const splash = mkParticles(34, '#bfeaff', 0.09, 0.9);
const sandFall = mkParticles(40, '#eecf92', 0.055, 1);
const smoke = mkParticles(14, '#cfd4da', 0.15, 0.45);
const prand = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };


// clouds: painted billboards far away (no fog, no ink)
const clouds = [];
{ const r = P.rng(90);
  for (let i = 0; i < 14; i++) {
    const c = document.createElement('canvas'); c.width = 600; c.height = 400; const pen = new T.Pen(c.getContext('2d')); pen.ol = 0;
    pen.g.translate(300, 200); pen.g.scale(1.4, 1.2); pen.g.translate(-300, -200); T.fxCloud(pen, i + 1);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.667), new THREE.MeshBasicMaterial({ map: P.tex(c), transparent: true, fog: false, depthWrite: false }));
    const a = r() * Math.PI * 2, d = 650 + r() * 250; m.position.set(Math.cos(a) * d, 120 + r() * 160, Math.sin(a) * d); m.scale.setScalar(160 + r() * 140);
    m.userData.ndSkip = true; m.renderOrder = -1; scene.add(m); clouds.push(m);
  } }

// ---------- cards ----------
const CW = 1200, CH = 2000, CM = 2.25; // canvas px, card height in metres (design 600x1000 -> 2.25 m)
const cardGeo = new THREE.PlaneGeometry(CM * 0.6, CM); cardGeo.translate(0, CM / 2 - CM * 0.025, 0);
const blobTex = P.tex(P.radial('20,14,30', 0.6));
class Card {
  constructor(scale = 1) {
    [this.c, this.g] = (() => { const c = document.createElement('canvas'); c.width = CW; c.height = CH; return [c, c.getContext('2d')]; })();
    this.t = new THREE.CanvasTexture(this.c); this.t.colorSpace = THREE.SRGBColorSpace; this.t.anisotropy = 4;
    this.mat = new THREE.MeshBasicMaterial({ map: this.t, transparent: true, alphaTest: 0.02, side: THREE.DoubleSide, fog: true });
    this.mesh = new THREE.Mesh(cardGeo, this.mat); this.mesh.userData.nd = cardNd(this.t); this.mesh.castShadow = true;
    this.mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: this.t, alphaTest: 0.5 });
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, fog: true }));
    this.blob.rotation.x = -Math.PI / 2; this.blob.userData.ndSkip = true; this.blob.renderOrder = 1;
    scene.add(this.mesh); scene.add(this.blob); this.key = ''; this.mesh.visible = this.blob.visible = false;
  }
  draw(key, fn, sticker = false) {
    if (key === this.key) return; this.key = key;
    const g = this.g; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, CW, CH); g.setTransform(CW / 600, 0, 0, CH / 1000, 0, 0);
    const p = new T.Pen(g); fn(p); this.t.needsUpdate = true;
    if (sticker) {
      // ricksclips house style: thick white "sticker" halo around the character silhouette,
      // stamped in 8 directions behind the drawing so the character always pops off the background
      const sil = document.createElement('canvas'); sil.width = CW; sil.height = CH;
      const sg = sil.getContext('2d'); sg.drawImage(this.c, 0, 0);
      sg.globalCompositeOperation = 'source-in'; sg.fillStyle = '#ffffff'; sg.fillRect(0, 0, CW, CH);
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'destination-over';
      const d = 24; // canvas px (~12 design units)
      for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d], [d, d], [-d, -d], [d, -d], [-d, d]]) g.drawImage(sil, dx, dy);
      g.restore();
      this.t.needsUpdate = true;
    }
  }
}
const cards = []; const getCard = (i) => cards[i] || (cards[i] = new Card());

// ---------- render targets & post ----------
const rtColor = new THREE.WebGLRenderTarget(W, H, { samples: 4, type: THREE.HalfFloatType });
const rtNd = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
const rtInk = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType });
const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), fsGeo = new THREE.PlaneGeometry(2, 2);
const fs = (mat) => { const s = new THREE.Scene(); s.add(new THREE.Mesh(fsGeo, mat)); return s; };
const inkU = { col: { value: rtColor.texture }, nd: { value: rtNd.texture }, res: { value: new THREE.Vector2(W, H) }, px: { value: 1.6 }, fogCol: { value: new THREE.Color() },
  sat: { value: 1.08 }, lift: { value: new THREE.Color(0, 0, 0) }, gain: { value: new THREE.Color(1, 1, 1) }, vig: { value: 0.22 }, flash: { value: 0 } };
const inkScene = fs(new THREE.ShaderMaterial({ uniforms: inkU, vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
  fragmentShader: `uniform sampler2D col, nd; uniform vec2 res; uniform float px, sat, vig, flash; uniform vec3 fogCol, lift, gain; varying vec2 vUv;
  float edgeAt(vec2 uv, float r){
    vec4 c = texture2D(nd, uv); if (dot(c.rgb,c.rgb) < .01) return 0.; float d = c.a; vec3 n = c.rgb*2.-1.;
    float e = 0.; float rr = r * clamp(7./d, .62, 1.25);
    for (int i=0;i<16;i++){ float a = float(i)*.785398 + (i>7 ? .39 : 0.); float k = i>7 ? .5 : 1.;
      vec2 o = vec2(cos(a), sin(a))*rr*k/res; vec4 s = texture2D(nd, uv+o);
      float ds = s.a; bool card = dot(s.rgb,s.rgb) < .01;
      if (card && ds > 0.) continue;            // character cards: never outlined by the world ink
      if (card) ds = 1e4;                        // sky
      vec3 ns = s.rgb*2.-1.;
      e = max(e, smoothstep(.006, .02, (ds - d)/d));                           // depth jump, near side only
      if (!card && abs(ds-d)/d < .06) e = max(e, smoothstep(.88, .72, dot(n, ns)) * .9); // crease
    }
    return e * (1. - smoothstep(100., 400., d)*.85);
  }
  void main(){
    vec3 c = texture2D(col, vUv).rgb;
    float e = edgeAt(vUv, px);
    c = mix(c, vec3(.012,.01,.014), e);
    if (flash < -0.5) c = vec3(e);
    float l = dot(c, vec3(.299,.587,.114)); c = mix(vec3(l), c, sat);
    c = c*gain + lift;
    vec2 q = vUv-.5; c *= 1. - vig*dot(q*vec2(1.,.75), q*vec2(1.,.75))*2.2;
    c = mix(c, vec3(1.), flash);
    gl_FragColor = vec4(c,1.); }` }));
const dofU = { src: { value: rtInk.texture }, nd: { value: rtNd.texture }, res: { value: new THREE.Vector2(W, H) }, focus: { value: 5 }, cinf: { value: 0 }, near: { value: 1 } };
const dofScene = fs(new THREE.ShaderMaterial({ uniforms: dofU, vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
  fragmentShader: `uniform sampler2D src, nd; uniform vec2 res; uniform float focus, cinf, near; varying vec2 vUv;
  float coc(vec2 uv){ float d = texture2D(nd, uv).a; if (d <= 0.) d = 2000.; float k = 1. - focus/d; return k > 0. ? cinf*k : min(-k*cinf*near, cinf*1.4); }
  void main(){
    float c0 = coc(vUv);
    if (cinf < .5 || c0 < .6) { gl_FragColor = linearToOutputTexel(vec4(texture2D(src, vUv).rgb, 1.)); return; }
    vec3 acc = vec3(0.); float wsum = 0.;
    for (int i=0;i<48;i++){ float fi = float(i); float r = sqrt((fi+.5)/48.); float a = fi*2.39996;
      vec2 o = vec2(cos(a), sin(a))*r*c0/res; float cs = coc(vUv+o);
      float w = smoothstep(r*c0-1.5, r*c0+.5, cs + .5);
      acc += texture2D(src, vUv+o).rgb*w; wsum += w; }
    gl_FragColor = linearToOutputTexel(vec4(acc/max(wsum,1e-3), 1.)); }` }));
// final copy with sRGB handled by the renderer output (we render to screen with linear->sRGB in the shader chunk)
dofScene.children[0].material.toneMapped = false;

// ---------- per-frame state ----------
const tmpV = new THREE.Vector3();
function applyLight(L, f) {
  hemi.color.set(L.sky); hemi.groundColor.set(L.ground); hemi.intensity = L.hemi;
  sun.color.set(L.sun); sun.intensity = L.sunI;
  scene.fog.color.set(L.fog); scene.fog.near = L.fogNear; scene.fog.far = L.fogFar;
  skyU.top.value.set(L.skyTop); skyU.hor.value.set(L.skyHor); skyU.sunCol.value.set(L.sunDisc || '#000'); skyU.sunSize.value = L.sunSize || 0;
  inkU.sat.value = L.sat; inkU.gain.value.set(L.gain || '#ffffff'); inkU.lift.value.set(L.lift || '#000000');
  waterU.deep.value.set(L.waterDeep); waterU.shal.value.set(L.waterShal); waterU.glint.value.set(L.glint);
}
function placeSun(L, focus) {
  // sun direction from azimuth/elevation in world space
  const az = rx(L.az), el = rx(L.el); tmpV.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
  skyU.sunDir.value.copy(tmpV);
  sun.position.copy(focus).addScaledVector(tmpV, 80); sun.target.position.copy(focus);
  const ext = L.shadowExt || 30, sc = sun.shadow.camera; sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = 200; sc.updateProjectionMatrix();
}

function worldState(S, f) {
  const tr = truckAt(f);
  const moving = (f > 270 && f < 1440) || f > 1660;
  const slip = f > 1030 && f < 1210;                       // roda selip di lumpur tanjakan
  const shake = slip ? Math.sin(f * 1.7) * 0.035 : (moving ? Math.sin(f * 0.9) * 0.012 : 0);
  truck.g.position.set(tr.x, tr.y + Math.abs(shake) * 0.4, 0);
  truck.g.rotation.z = tr.pitch + shake;
  // roda berputar sesuai jarak tempuh (selip = muter lebih cepat)
  const dist = tr.x + 11.5 + (slip ? (f - 1030) * 0.012 : f > 1210 ? 2.16 : 0);
  for (const w of truck.wheels) w.rotation.z = -dist / 0.54;
  // muatan pasir di bak: tumbuh saat dimuat, hilang saat dump
  const loadAmt = smooth(ramp(f, 165, 225)) * (1 - smooth(ramp(f, 1490, 1600)));
  truck.load.scale.set(1.12, Math.max(0.001, loadAmt * 0.95), 0.72);
  truck.load.visible = loadAmt > 0.02;
  // bak miring saat dump
  const tilt = smooth(ramp(f, 1445, 1530)) * (1 - smooth(ramp(f, 1605, 1660)));
  truck.bed.rotation.z = tilt * 0.62;
  const pileAmt = smooth(ramp(f, 1500, 1610));
  dumpPile.scale.set(Math.max(0.001, pileAmt), Math.max(0.001, pileAmt), Math.max(0.001, pileAmt));
  dumpPile.position.y = 1.9 + 0.675 * pileAmt - 0.03;
  // ekskavator: gali (0-90) -> putar ke truk (90-150) -> tuang (150-225) -> balik (225-300), lalu gali lagi pelan
  const cyc = f < 300 ? f : 300 + ((f - 300) % 420);
  let slewY, boomZ, stickZ, buckZ;
  if (cyc < 90) { const t = smooth(ramp(cyc, 0, 90)); slewY = -1.3; boomZ = lerp(0.62, 0.18, t); stickZ = lerp(-0.5, -1.25, t); buckZ = lerp(0.2, 1.15, t); }
  else if (cyc < 150) { const t = smooth(ramp(cyc, 90, 150)); slewY = lerp(-1.3, 0.95, t); boomZ = lerp(0.18, 1.0, t); stickZ = lerp(-1.25, -1.75, t); buckZ = 1.15; }
  else if (cyc < 225) { const t = smooth(ramp(cyc, 150, 200)); slewY = 0.95; boomZ = 1.0; stickZ = -1.75; buckZ = lerp(1.15, -0.55, t); }
  else { const t = smooth(ramp(cyc, 225, 300)); slewY = lerp(0.95, -1.3, t); boomZ = lerp(1.0, 0.62, t); stickZ = lerp(-1.75, -0.5, t); buckZ = lerp(-0.55, 0.2, t); }
  exca.slew.rotation.y = slewY; exca.boom.rotation.z = boomZ; exca.stick.rotation.z = stickZ; exca.bucketG.rotation.z = buckZ;
  exca.bucketSand.visible = (cyc >= 70 && cyc < 165);
  // bulldozer mendorong pelan di akhir
  const dz = smooth(ramp(f, 1560, 1760));
  dozer.position.set(15.6 - dz * 1.4, 1.9, -4.4 + dz * 0.9);
  dozer.rotation.y = 2.5 - dz * 0.3;
  // riak sungai mengalir
  ripples.forEach((r, i) => { r.position.z = -15 + ((i * 1.8 + f * 0.045) % 30); });
  // partikel debu di belakang roda saat jalan (bukan di sungai)
  const inRiver = tr.x > 0.9 && tr.x < 4.3;
  dust.forEach((p, i) => {
    if (!moving || inRiver) { p.position.y = -10; return; }
    const ph = ((f * 0.09 + i / dust.length) % 1);
    p.position.set(tr.x - 2.1 - ph * 2.6, tr.y + 0.25 + ph * 0.9 + prand(i, 1) * 0.3, (prand(i, 2) - 0.5) * 1.7);
    const s = 0.5 + ph * 1.7; p.scale.set(s, s * 0.7, s);
    p.material.opacity = 0.42 * (1 - ph);
  });
  // cipratan air saat nyeberang sungai
  splash.forEach((p, i) => {
    if (!inRiver || f < 640 || f > 920) { p.position.y = -10; return; }
    const ph = ((f * 0.14 + i / splash.length) % 1);
    const side = i % 2 ? 1 : -1;
    p.position.set(tr.x + (prand(i, 3) - 0.5) * 3.4, 0.12 + Math.sin(ph * Math.PI) * (0.55 + prand(i, 4) * 0.6), side * (1.05 + ph * 0.85));
    p.scale.setScalar(0.7 + ph * 0.9);
  });
  // pasir jatuh: dari bucket ke bak (150-225) dan dari bak ke tumpukan (1500-1610)
  sandFall.forEach((p, i) => {
    let src = null;
    if (f >= 155 && f < 228) src = [-12.1, 3.35, -0.6];
    else if (f >= 1495 && f < 1615) src = [12.15, 3.6, 0];
    if (!src) { p.position.y = -10; return; }
    const ph = ((f * 0.22 + i / sandFall.length) % 1);
    p.position.set(src[0] + (prand(i, 5) - 0.5) * 0.75, src[1] - ph * 1.55, src[2] + (prand(i, 6) - 0.5) * 1.15);
    p.scale.setScalar(0.8 + prand(i, 7) * 0.7);
  });
  // asap knalpot saat mesin kerja keras
  const hard = slip || (f > 900 && f < 1330) || (f > 255 && f < 330);
  smoke.forEach((p, i) => {
    if (!hard && !moving) { p.position.y = -10; return; }
    const ph = ((f * (hard ? 0.16 : 0.08) + i / smoke.length) % 1);
    p.position.set(tr.x + 0.82 - ph * 0.8, tr.y + 3.0 + ph * 1.15, -0.88 + (prand(i, 8) - 0.5) * 0.3);
    const s = 0.5 + ph * (hard ? 2.0 : 1.2); p.scale.set(s, s, s);
    p.material.opacity = (hard ? 0.5 : 0.3) * (1 - ph);
  });
}

function drawActors(list, cam) {
  cards.forEach((c) => { c.mesh.visible = c.blob.visible = false; });
  list.forEach((a, i) => {
    const c = getCard(i);
    c.draw(a.key, a.draw, a.sticker);
    c.mesh.visible = true; c.mesh.position.set(a.x, a.y, a.z);
    const s = a.s || 1; c.mesh.scale.set(s * (a.flip ? -1 : 1), s, s);
    c.mesh.rotation.set(0, Math.atan2(cam.position.x - a.x, cam.position.z - a.z) + (a.yaw || 0), a.roll || 0);
    c.mat.color.set(a.tint || '#ffffff'); c.mat.opacity = a.alpha ?? 1;
    c.mesh.castShadow = a.shadow !== false;
    c.mesh.renderOrder = a.order || 2;
    if (a.blob !== false && a.y < DECK + 0.5) { c.blob.visible = true; c.blob.position.set(a.x, (a.ground ?? DECK) + 0.02, a.z); c.blob.scale.set(0.95 * s, 0.6 * s, 1); }
  });
}


const swapForNd = (on) => {
  scene.traverse((o) => {
    if (!o.isMesh) return;
    if (on) {
      o.userData.mat0 = o.material;
      if (o.userData.ndSkip) { o.userData.vis0 = o.visible; o.visible = false; return; }
      if (o === sky || o.userData.sky) { o.userData.vis0 = o.visible; o.visible = false; return; }
      o.material = o.userData.nd || ndMat;
    } else {
      o.material = o.userData.mat0; if (o.userData.vis0 !== undefined) { o.visible = o.userData.vis0; delete o.userData.vis0; }
    }
  });
};

window.renderFrame = (f) => {
  const S = shotAt(f), L = lightFor(S, f), C = camAt(f);
  applyLight(L, f);
  camera.position.set(...C.pos); camera.up.set(0, 1, 0); camera.lookAt(...C.look); camera.rotateZ(rx(C.roll || 0));
  camera.fov = C.fov; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  const W_ = worldAt(f); worldState(W_, f);
  placeSun(L, new THREE.Vector3(...(C.shadowAt || C.look)));
  drawActors([...actorsAt(f, T), ...fxAt(f, T)], camera);
  sky.position.copy(camera.position);
  for (const c of clouds) c.quaternion.copy(camera.quaternion);
  // pass A: colour
  renderer.setRenderTarget(rtColor); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(scene, camera);
  // pass B: normal + depth
  const fog = scene.fog; scene.fog = null; const sm = renderer.shadowMap.enabled; renderer.shadowMap.enabled = false; renderer.shadowMap.autoUpdate = false;
  swapForNd(true); renderer.setRenderTarget(rtNd); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, camera); swapForNd(false);
  scene.fog = fog; renderer.shadowMap.enabled = sm; renderer.shadowMap.autoUpdate = true;
  if (window.DEBUG_ND) { const dm = new THREE.MeshBasicMaterial({ map: rtNd.texture }); const ds = fs(dm); renderer.setRenderTarget(null); renderer.render(ds, fsCam); return true; }
  // ink + grade
  const D = dofAt(f);
  inkU.px.value = 2.0; inkU.flash.value = window.DEBUG_E ? -1 : (C.flash || 0); inkU.vig.value = L.vig ?? 0.22;
  renderer.setRenderTarget(rtInk); renderer.render(inkScene, fsCam);
  // lens
  dofU.focus.value = D.focus; dofU.cinf.value = D.cinf; dofU.near.value = D.near ?? 1;
  renderer.setRenderTarget(null); renderer.render(dofScene, fsCam);
  return true;
};
window.TOTAL = TOTAL;
window.ready = true;
