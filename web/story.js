// Truk Tambang Pasir — contoh konten bocil, engine kit cartoon-audio-short.
// 60 dtk @30fps. Tanpa narasi: mesin + SFX + musik ceria.
export const FPS = 30, TOTAL = 1800, DECK = 0;
export const SHOTS = [{ id: 'glide', a: 0, b: 1799, light: 'siang' }];
export const shotAt = () => SHOTS[0];
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const smooth = (t) => { t = clamp(t); return t * t * t * (t * (t * 6 - 15) + 10); };
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
export const ramp = (f, a, b) => clamp((f - a) / (b - a));
const easeIO = (t) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

export const LIGHTS = {
  siang: { az: 55, el: 48, sky: '#cfe8ff', ground: '#8a7a52', hemi: 1.5, sun: '#fff1d6', sunI: 3.0, fog: '#cfe4f2', fogNear: 55, fogFar: 460,
    skyTop: '#3f8fe0', skyHor: '#cfeeff', sunDisc: '#fff6d8', sunSize: 0.004, sat: 1.16, gain: '#ffffff', waterDeep: '#1f7fa8', waterShal: '#54c2e0',
    glint: '#ffffff', vig: 0.16, shadowExt: 16 },
};
export const lightFor = () => ({ ...LIGHTS.siang });

// ---- jalur truk (sumbu X), tanah menanjak mulai x=6.5 ----
export const groundY = (x) => x < 6.5 ? 0 : x > 12.5 ? 1.9 : (x - 6.5) / 6 * 1.9;
const SEG = [
  [0, 270, -11.5, -11.5],
  [270, 660, -11.5, 0.4],
  [660, 900, 0.4, 4.7],
  [900, 1330, 4.7, 12.9],
  [1330, 1440, 12.9, 14.3],
  [1440, 1660, 14.3, 14.3],
  [1660, 1800, 14.3, 16.1],
];
export const truckAt = (f) => {
  let x = SEG[SEG.length - 1][3];
  for (const [a, b, x0, x1] of SEG) if (f >= a && f <= b) { x = lerp(x0, x1, easeIO(ramp(f, a, b))); break; }
  const y = groundY(x);
  const pitch = Math.atan2(groundY(x + 1.6) - groundY(x - 1.6), 3.2);
  return { x, y, pitch };
};

const KEYS = [
  { f: 0,    pos: [-8.6, 4.0, 15.5], look: [-12.2, 1.7, -1.4], fov: 44 },
  { f: 270,  pos: [-8.8, 3.7, 16.0], look: [-11.8, 1.5, -0.8], fov: 44 },
  { f: 470,  pos: [-3.4, 3.6, 16.5], look: [-5.8, 1.3, 0],    fov: 44 },
  { f: 660,  pos: [2.8, 3.3, 15.5],  look: [0.6, 1.1, 0],     fov: 44 },
  { f: 790,  pos: [4.8, 3.1, 15.0],  look: [2.6, 0.9, 0],     fov: 44 },
  { f: 900,  pos: [7.0, 3.5, 16.0],  look: [4.9, 1.2, 0],     fov: 44 },
  { f: 1120, pos: [10.8, 4.6, 16.5], look: [8.6, 2.0, 0],     fov: 44 },
  { f: 1330, pos: [15.0, 5.8, 16.5], look: [12.9, 3.1, 0],    fov: 44 },
  { f: 1440, pos: [10.4, 6.2, 16.0], look: [13.2, 3.2, 0],    fov: 46 },
  { f: 1660, pos: [10.6, 6.4, 17.0], look: [13.4, 3.2, 0],    fov: 46 },
  { f: 1799, pos: [12.2, 8.0, 20.5], look: [14.3, 2.6, -1],   fov: 48 },
];
export const camAt = (f) => {
  let c;
  if (f <= KEYS[0].f) c = { ...KEYS[0] };
  else if (f >= KEYS[KEYS.length - 1].f) c = { ...KEYS[KEYS.length - 1] };
  else for (let i = 0; i < KEYS.length - 1; i++) if (f >= KEYS[i].f && f <= KEYS[i + 1].f) {
    const t = smooth((f - KEYS[i].f) / (KEYS[i + 1].f - KEYS[i].f)), a = KEYS[i], b = KEYS[i + 1];
    c = { pos: lerp3(a.pos, b.pos, t), look: lerp3(a.look, b.look, t), fov: lerp(a.fov, b.fov, t), roll: 0 };
  }
  const tr = truckAt(f);
  const k = f < 270 ? 0 : f < 1440 ? 0.62 : 0.25;   // kamera nempel truk saat jalan
  const dx = (tr.x - 0.3 - c.look[0]) * k;
  c.pos = [c.pos[0] + dx, c.pos[1], c.pos[2]]; c.look = [c.look[0] + dx, c.look[1], c.look[2]];
  c.shadowAt = [tr.x, tr.y + 1, 0];
  return c;
};
export const dofAt = () => ({ focus: 12, cinf: 3, near: 1 });
export const worldAt = (f) => ({ f });
export const actorsAt = () => [];
export const fxAt = () => [];
