import * as THREE from 'three';
import type { AppearanceId, LocationId, NpcRole, TemplateId, Trait } from '../../domain/types.ts';
import { figure, type Figure, type Look } from './figures.ts';
import { col, rng, uniforms, type V3 } from './kit.ts';
import { PLACE, POND, buildLand, buildPond, height, roads, standing } from './land.ts';
import { MARK_AT, markFigure, storyFigure, type MarkLook } from './marks.ts';
import { buildTown } from './town.ts';

export interface Person { id: string; name: string; species: AppearanceId; seed: number; trait: Trait; role: NpcRole | null; at: LocationId; path: LocationId[] | null; started: number; arrive: number; doing: 'rest' | 'gather' | null; me: boolean; ghost?: boolean }
export interface StoryPin { id: string; template: TemplateId; at: LocationId; mine: boolean; title: string }
export type Pick = { kind: 'place'; id: LocationId } | { kind: 'person'; id: string } | { kind: 'story'; id: string } | { kind: 'mark'; id: string };
export interface Words { place: Record<LocationId, string>; goto: (l: string) => string }
interface Actor { p: Person; f: Figure; x: number; z: number; tx: number; tz: number; face: number; phase: number; slot: number; walk: number; blink: number; tag: HTMLElement; bubble: HTMLElement | null; until: number; talk: number; fade: number }

/** Light of the town at each hour: sun, sky, ground bounce, desk, and how much the lamps matter. */
const KEYS: [number, string, number, string, string, number, string, number][] = [
  [0, '#a9c2ee', 0.95, '#7690b8', '#4c5264', 1.5, '#1d2933', 1], [4.6, '#a9c2ee', 0.95, '#7c96bb', '#50586a', 1.5, '#202d37', 1], [6.4, '#ffbf92', 1.9, '#c5c6dd', '#94816f', 1.35, '#cdb9a6', 0.45], [8.5, '#ffeccb', 2.7, '#eaf0ee', '#bba883', 1.5, '#ecdfc6', 0],
  [15.5, '#fff0d2', 2.75, '#ebf0ec', '#bba883', 1.5, '#efe3cb', 0], [17.6, '#ffd39c', 2.4, '#ecdfdc', '#b89c80', 1.5, '#ecd3ad', 0.12], [19.1, '#ffae86', 1.45, '#bdb1d3', '#80706f', 1.75, '#8f7d84', 0.8], [20.6, '#a3b6e2', 1.0, '#7a90b6', '#4e5466', 1.5, '#24303b', 1], [24, '#a9c2ee', 0.95, '#7690b8', '#4c5264', 1.5, '#1d2933', 1],
];
const PITCH = 0.72, YAW = 0.16;

export class Town {
  readonly canvas: HTMLCanvasElement; readonly layer: HTMLElement; onPick: (p: Pick) => void = () => {}; onNight: (dark: number) => void = () => {}; now: () => number = Date.now;
  private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(20, 1, 10, 140); private sun = new THREE.DirectionalLight('#fff', 2.5); private sky = new THREE.HemisphereLight('#fff', '#ccc', 1.4);
  private lampLights: { l: THREE.PointLight; k: number }[] = []; private halos: { s: THREE.Sprite; k: number }[] = []; private actors = new Map<string, Actor>(); private pins = new Map<string, { o: THREE.Group; el: HTMLElement; pin: StoryPin }>(); private marks = new Map<string, { key: string; g: THREE.Group; spin: THREE.Object3D[]; halo: THREE.Sprite | null; born: number; el: HTMLElement }>();
  private view = { x: 0, z: 1, w: 34 }; private goal = { x: 0, z: 1, w: 34 }; private pad = { l: 0, r: 0, t: 0, b: 0 }; private size = { w: 1, h: 1 }; private hour = 12; private want = 12; private raf = 0; private last = 0; private t = 0; private slow = 0; private dpr = 1; private bg = new THREE.Color(); private desk = deskMaterial(); private shade = new THREE.ShadowMaterial({ color: '#4a3524', opacity: 0.3 }); private smoke: THREE.Mesh[] = []; private flies!: THREE.Points; private clouds: THREE.Group[] = []; private halo!: THREE.Texture; private placeTags = new Map<LocationId, HTMLElement>(); private still: boolean; private dragging = false; private free = 0; private bugs: { o: THREE.Group; a: number }[] = []; private birth = performance.now(); private faces = new Map<string, string>(); private skip = false; private lit = false;

  /** Build in slices with room for the page to breathe between them, and let the driver compile shaders on its own time. */
  static async create(canvas: HTMLCanvasElement, layer: HTMLElement, o: { calm?: boolean; preserve?: boolean; detail?: number } = {}) {
    const breathe = () => new Promise<void>((ok) => { const c = new MessageChannel(); c.port1.onmessage = () => ok(); setTimeout(() => c.port2.postMessage(0), 0); }), t = new Town(canvas, layer, o);
    for (const step of t.steps(o)) { await breathe(); step(); } await breathe(); t.resize(); t.light(t.hour); await Promise.race([t.r.compileAsync(t.scene, t.cam).catch(() => {}), new Promise((ok) => setTimeout(ok, 4000))]); return t;
  }
  private constructor(canvas: HTMLCanvasElement, layer: HTMLElement, o: { calm?: boolean; preserve?: boolean; detail?: number }) {
    this.canvas = canvas; this.layer = layer; this.still = !!o.calm; if (this.still) uniforms.uWind.value = 0;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!o.preserve }); this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFShadowMap; this.r.toneMapping = THREE.NeutralToneMapping; this.r.toneMappingExposure = 1.0; this.r.debug.checkShaderErrors = !!o.preserve; this.dpr = Math.min(devicePixelRatio || 1, 2); this.halo = haloTexture();
  }
  private *steps(o: { detail?: number }): Generator<() => void> {
    yield () => { this.scene.add(buildLand(o.detail ?? (Math.min(innerWidth, innerHeight) < 520 ? 1536 : 2048)), buildPond()); }; yield () => { this.furnish(buildTown()); };
  }
  private furnish({ group, lamps }: ReturnType<typeof buildTown>) {
    const canvas = this.canvas; this.scene.add(group);
    const desk = new THREE.Mesh(new THREE.PlaneGeometry(260, 200), this.desk); desk.rotation.x = -Math.PI / 2; desk.position.y = -2.18; const shade = new THREE.Mesh(desk.geometry, this.shade); shade.rotation.x = -Math.PI / 2; shade.position.y = -2.16; shade.receiveShadow = true; this.scene.add(desk, shade);
    const s = this.sun.shadow; this.sun.castShadow = true; s.mapSize.set(2048, 2048); s.camera.left = -20; s.camera.right = 20; s.camera.top = 19; s.camera.bottom = -19; s.camera.near = 5; s.camera.far = 80; s.bias = -0.0006; s.normalBias = 0.035; s.radius = 5; this.scene.add(this.sun, this.sun.target, this.sky);
    for (const l of lamps) { const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.halo, color: '#ffbf6e', transparent: true, depthTest: false, blending: THREE.AdditiveBlending, depthWrite: false })); h.position.set(...l.p); h.scale.setScalar(l.size); this.scene.add(h); this.halos.push({ s: h, k: 0.55 }); if (l.light) { const p = new THREE.PointLight('#ffae5c', 0, 9.5, 1.5); p.position.set(l.p[0], l.p[1] + 0.2, l.p[2] + 0.5); this.scene.add(p); this.lampLights.push({ l: p, k: l.light * 15 }); } }
    this.weather(); for (const l of Object.keys(PLACE) as LocationId[]) this.placeTags.set(l, this.tag('place', () => this.onPick({ kind: 'place', id: l })));
    this.gestures(); new ResizeObserver(() => this.resize()).observe(canvas.parentElement!); this.loop = this.loop.bind(this); document.addEventListener('visibilitychange', () => { if (this.lit) { if (document.hidden) this.pause(); else this.play(); } });
  }
  // ── What the outside world tells the scene ────────────────────────────────────────────────────
  words(w: Words) { for (const [l, el] of this.placeTags) { el.textContent = w.place[l]; el.setAttribute('aria-label', w.goto(w.place[l])); } }
  time(hour: number, now = false) { this.want = hour; if (now) { this.hour = hour; this.light(hour); } }
  people(list: Person[]) {
    const seen = new Set(list.map((p) => p.id)); for (const [id, a] of this.actors) if (!seen.has(id)) { this.scene.remove(a.f.root); a.tag.remove(); a.bubble?.remove(); this.actors.delete(id); }
    for (const p of list) {
      let a = this.actors.get(p.id); const slot = a && a.p.at === p.at && !a.p.path && !p.path ? a.slot : this.slot(p);
      if (a && (a.p.species !== p.species || a.p.seed !== p.seed || a.p.trait !== p.trait)) { this.scene.remove(a.f.root); a.f = figure(p); a.f.root.scale.setScalar(SCALE); this.scene.add(a.f.root); a.fade = 0.01; }
      if (!a) { const f = figure(p), [x, z] = standing(p.at, slot); f.root.scale.setScalar(SCALE); this.scene.add(f.root); a = { p, f, x, z, tx: x, tz: z, face: 0.3 + (p.seed % 100) / 100 - 0.5, phase: (p.seed % 628) / 100, slot, walk: 0, blink: 2, tag: this.tag(`person${p.me ? ' me' : p.role ? ' npc' : ''}`, () => this.onPick({ kind: 'person', id: p.id })), bubble: null, until: 0, talk: 0, fade: performance.now() - this.birth < 1500 ? 1 : 0.01 }; this.actors.set(p.id, a); }
      a.p = p; a.slot = slot; a.tag.textContent = p.name; a.tag.classList.toggle('me', p.me); [a.tx, a.tz] = standing(p.at, slot);
    }
  }
  private slot(p: Person) { const taken = new Set([...this.actors.values()].filter((a) => a.p.id !== p.id && a.p.at === p.at && !a.p.path).map((a) => a.slot)); let i = p.me ? 0 : 1 + (p.seed % 5); while (taken.has(i)) i++; return i; }
  stories(list: StoryPin[]) {
    const seen = new Set(list.map((s) => s.id)); for (const [id, s] of this.pins) if (!seen.has(id)) { this.scene.remove(s.o); s.el.remove(); this.pins.delete(id); }
    for (const pin of list) { let s = this.pins.get(pin.id); if (!s) { const o = storyFigure(pin.template); this.scene.add(o); s = { o, pin, el: this.tag('story', () => this.onPick({ kind: 'story', id: pin.id })) }; this.pins.set(pin.id, s); } s.pin = pin; s.el.textContent = pin.title; s.el.classList.toggle('mine', pin.mine); }
  }
  setMarks(list: (MarkLook & { id: string; label: string })[]) {
    const seen = new Set(list.map((m) => m.spot as string)); for (const [k, m] of this.marks) if (!seen.has(k)) this.drop(k, m);
    for (const m of list) { const key = `${m.id}:${m.ending_id}`, old = this.marks.get(m.spot); if (old?.key === key) { old.el.setAttribute('aria-label', m.label); continue; } if (old) this.drop(m.spot, old);
      const f = markFigure(m); this.scene.add(f.group); let halo: THREE.Sprite | null = null; if (f.light) { halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.halo, color: '#ffc677', transparent: true, depthTest: false, blending: THREE.AdditiveBlending, depthWrite: false })); halo.position.set(...f.light.p).add(f.group.position); halo.scale.setScalar(f.light.size); this.scene.add(halo); }
      const el = this.tag('mark', () => this.onPick({ kind: 'mark', id: m.id })); el.setAttribute('aria-label', m.label); this.marks.set(m.spot, { key, g: f.group, spin: f.spin, halo, born: performance.now() - this.birth < 2500 ? -1e6 : performance.now(), el }); }
  }
  private drop(k: string, m: { g: THREE.Group; halo: THREE.Sprite | null; el: HTMLElement }) { this.scene.remove(m.g); if (m.halo) this.scene.remove(m.halo); m.el.remove(); this.marks.delete(k); }
  /** Speech above someone's head, for as long as it takes to read. */
  say(id: string, text: string, delay = 0) { setTimeout(() => { const a = this.actors.get(id); if (!a) return; a.bubble?.remove(); const b = document.createElement('div'); b.className = 'bubble'; b.textContent = text; b.setAttribute('aria-hidden', 'true'); this.layer.append(b); a.bubble = b; a.until = this.t + 2.6 + Math.min(5, text.length * 0.09); a.talk = this.t + Math.min(2.4, 0.5 + text.length * 0.05); }, delay); }
  cheer(id: string) { const a = this.actors.get(id); if (a) a.talk = this.t + 2.2; }
  look(at: LocationId | { spot: string } | { person: string } | 'town', w?: number, now = false) {
    const narrow = this.size.w / this.size.h < 0.95; let x = 0.1, z = 0.35, width = 34.5;
    if (typeof at === 'string' && at !== 'town') { ({ x, z } = PLACE[at]); width = narrow ? 12.5 : 19; } else if (typeof at === 'object' && 'spot' in at) { const m = MARK_AT[at.spot as keyof typeof MARK_AT]; x = m[0]; z = m[2] - (m[1] > 2 ? 0.5 : 0); width = narrow ? 9.5 : 17; } else if (typeof at === 'object') { const a = this.actors.get(at.person); if (a) { x = a.x; z = a.z; } width = narrow ? 12.5 : 19; } else if (narrow) width = 21;
    this.goal = { x, z, w: w ?? width }; this.free = 0; if (now || this.still) this.view = { ...this.goal }; this.clamp();
  }
  /** Keep someone in frame without snatching the camera back from a person who is looking around. */
  follow(id: string) { const a = this.actors.get(id); if (!a || this.dragging || performance.now() - this.free < 6000) return; this.goal.x = a.x; this.goal.z = a.z; this.clamp(); }
  /** Space taken by panels, so the subject sits in what is left. */
  inset(p: Partial<typeof this.pad>) { this.pad = { l: 0, r: 0, t: 0, b: 0, ...p }; }
  get wide() { return this.size.w / this.size.h >= 0.95; }
  /** First light: everything is in place, so start moving. */
  begin() { this.lit = true; this.birth = performance.now(); this.play(); }
  play() { if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.loop); } }
  pause() { cancelAnimationFrame(this.raf); this.raf = 0; }
  dispose() { this.pause(); this.r.dispose(); this.layer.replaceChildren(); }
  frame(steps = 1) { for (let i = 0; i < steps; i++) this.step(1 / 30); this.r.render(this.scene, this.cam); }
  /** A small likeness for cards and lists, made by the same hands as the figure in town. */
  portrait(look: Look, size = 160): string {
    const key = `${look.species}:${look.seed}:${look.trait}:${look.role}:${size}`, hit = this.faces.get(key); if (hit) return hit;
    const s = new THREE.Scene(), f = figure(look), c = new THREE.PerspectiveCamera(16, 1, 1, 30), k = new THREE.DirectionalLight('#fff3dc', 2.6), top = f.height; k.position.set(-3, 5, 6); s.add(f.root, k, new THREE.HemisphereLight('#f4f3ee', '#c9ab8c', 1.7)); f.root.rotation.y = 0.24; f.arms[1].rotation.z = 0.12; f.arms[0].rotation.z = -0.12; c.position.set(0, top * 0.62 + 0.7, 7.4); c.lookAt(0, top * 0.62, 0); c.fov = 2 * THREE.MathUtils.radToDeg(Math.atan((top * 0.47) / 7.4)); c.updateProjectionMatrix();
    const px = size, t = new THREE.WebGLRenderTarget(px, px, { samples: 4, colorSpace: THREE.SRGBColorSpace }), glow = uniforms.uGlow.value, shade = this.r.shadowMap.enabled; uniforms.uGlow.value = 0; this.r.shadowMap.enabled = false; const alpha = this.r.getClearAlpha(); this.r.setClearAlpha(0); this.r.setRenderTarget(t); this.r.clear(); this.r.render(s, c); const d = new Uint8Array(px * px * 4); this.r.readRenderTargetPixels(t, 0, 0, px, px, d); this.r.setRenderTarget(null); this.r.setClearAlpha(alpha); this.r.shadowMap.enabled = shade; uniforms.uGlow.value = glow; t.dispose();
    const cv = document.createElement('canvas'); cv.width = cv.height = px; const x = cv.getContext('2d')!, im = x.createImageData(px, px); for (let y = 0; y < px; y++) im.data.set(d.subarray((px - 1 - y) * px * 4, (px - y) * px * 4), y * px * 4); x.putImageData(im, 0, 0); const url = cv.toDataURL('image/png'); if (this.faces.size > 60) this.faces.clear(); this.faces.set(key, url); return url;
  }
  ground(x: number, z: number) { return height(x, z); }
  snapshot(type = 'image/jpeg', q = 0.92) { this.r.render(this.scene, this.cam); return this.canvas.toDataURL(type, q); }

  // ── Building and moving ───────────────────────────────────────────────────────────────────────
  private tag(kind: string, on: () => void) { const b = document.createElement('button'); b.type = 'button'; b.className = `tag ${kind} shy`; this.tidied = 0; /* appears once it has a place */ b.addEventListener('click', (e) => { e.stopPropagation(); on(); }); this.layer.append(b); return b; }
  private weather() {
    const puff = new THREE.SphereGeometry(0.22, 10, 8); for (const [x, y, z] of [[-9.55, 5.1, -8.05], [8.0, 5.4, -5.75]] as V3[]) for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(puff, new THREE.MeshStandardMaterial({ color: '#fbf4e6', transparent: true, roughness: 1, depthWrite: false })); m.userData = { x, y, z, o: i / 4 }; this.scene.add(m); this.smoke.push(m); }
    const f = rng(5), n = 70, p = new Float32Array(n * 3), s = new Float32Array(n); for (let i = 0; i < n; i++) { const w = i % 3; p.set(w ? [7.8 + (f() - 0.5) * 9, 0.5 + f() * 2.2, 7.5 + (f() - 0.5) * 6] : [-7 + (f() - 0.5) * 9, 0.4 + f() * 1.6, 7 + (f() - 0.5) * 5], i * 3); s[i] = f() * 100; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('seed', new THREE.BufferAttribute(s, 1)); this.flies = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...uniforms, uPx: { value: 1 } }, vertexShader: 'attribute float seed;uniform float uTime,uGlow,uPx;varying float a;void main(){vec3 q=position+vec3(sin(uTime*.4+seed)*.8,sin(uTime*.6+seed*2.)*.35,cos(uTime*.33+seed)*.6);a=uGlow*smoothstep(.1,.9,sin(uTime*1.1+seed*3.)*.5+.5);vec4 m=modelViewMatrix*vec4(q,1.);gl_Position=projectionMatrix*m;gl_PointSize=uPx;}', fragmentShader: 'varying float a;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(1.,.86,.45,smoothstep(.5,.0,d)*a);}' })); this.flies.frustumCulled = false; this.scene.add(this.flies);
    for (const [c, x, z] of [['#fff3df', -3.5, 8.6], ['#f3c56b', -8.2, 6.0], ['#c9dbe6', 2.4, 6.3]] as const) { const o = new THREE.Group(); for (const d of [-1, 1]) { const w = new THREE.Mesh(new THREE.CircleGeometry(0.11, 8).translate(0.1, 0, 0), new THREE.MeshStandardMaterial({ color: c, side: THREE.DoubleSide, roughness: 1 })); w.scale.x = d; w.rotation.x = -1.2; o.add(w); } o.userData = { x, z }; this.scene.add(o); this.bugs.push({ o, a: Math.abs(x * 3) }); }
  }
  private light(h: number) {
    let i = 0; while (i < KEYS.length - 2 && KEYS[i + 1][0] <= h) i++; const a = KEYS[i], b = KEYS[i + 1], t = THREE.MathUtils.smoothstep(h, a[0], b[0]), c = (n: 1 | 3 | 4 | 6) => col(a[n]).lerp(col(b[n]), t), v = (n: 2 | 5 | 7) => a[n] + (b[n] - a[n]) * t;
    this.sun.color.copy(c(1)); this.sun.intensity = v(2); this.sky.color.copy(c(3)); this.sky.groundColor.copy(c(4)); this.sky.intensity = v(5); this.bg.copy(c(6)); const glow = v(7); uniforms.uGlow.value = glow; this.scene.background = this.bg; this.desk.uniforms.uTop.value.copy(this.bg); this.desk.uniforms.uNight.value = glow; this.shade.opacity = 0.3 + glow * 0.12; this.shade.color.set(glow > 0.5 ? '#0b1219' : '#4a3524');
    if (!this.scene.fog) this.scene.fog = new THREE.Fog('#fff', 60, 104); this.scene.fog.color.copy(this.bg);
    const day = h > 5.4 && h < 20, q = day ? (h - 5.4) / 14.6 : (((h - 20 + 24) % 24) / 9.4), az = day ? 0.95 - q * 1.9 : -0.75 + q * 1.3, el = day ? 0.62 + Math.sin(q * Math.PI) * 0.42 : 0.95; this.sun.position.set(Math.sin(az) * Math.cos(el) * 40, Math.sin(el) * 40, (0.25 + Math.cos(az) * 0.55) * Math.cos(el) * 40);
    for (const l of this.lampLights) l.l.intensity = l.k * glow; for (const s of this.halos) s.s.material.opacity = s.k * glow; this.onNight(glow);
  }
  private resize() { const b = this.canvas.parentElement!.getBoundingClientRect(); this.size = { w: Math.max(1, b.width), h: Math.max(1, b.height) }; this.r.setPixelRatio(this.dpr); this.r.setSize(this.size.w, this.size.h, false); (this.flies.material as THREE.ShaderMaterial).uniforms.uPx.value = 9 * this.dpr; this.clamp(); this.place(); }
  private clamp() { for (const v of [this.goal, this.view]) { v.w = Math.min(44, Math.max(7, v.w)); v.x = Math.min(14, Math.max(-14, v.x)); v.z = Math.min(12, Math.max(-9.5, v.z)); } }
  /** Frame `view.w` world units across the free part of the screen; never let the height cut the subject. */
  private place() {
    const { w, h } = this.size, fw = Math.max(80, w - this.pad.l - this.pad.r), fh = Math.max(80, h - this.pad.t - this.pad.b); const units = Math.max(this.view.w, (this.view.w * 0.60 * fw) / fh), perPx = units / fw, tan = Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2)), dist = (perPx * h) / 2 / tan;
    this.cam.aspect = w / h; this.cam.near = Math.max(1, dist - 45); this.cam.far = dist + 90; if (this.scene.fog) { (this.scene.fog as THREE.Fog).near = dist + 14; (this.scene.fog as THREE.Fog).far = dist + 62; }
    const dx = ((this.pad.r - this.pad.l) / 2) * perPx, dy = ((this.pad.b - this.pad.t) / 2) * perPx, cx = this.view.x, cz = this.view.z, dir = new THREE.Vector3(Math.sin(YAW) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(YAW) * Math.cos(PITCH)); this.cam.position.set(cx, 0.9, cz).addScaledVector(dir, dist); this.cam.lookAt(cx, 0.9, cz); this.cam.updateMatrixWorld(); const right = new THREE.Vector3().setFromMatrixColumn(this.cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(this.cam.matrixWorld, 1); this.cam.position.addScaledVector(right, dx).addScaledVector(up, -dy); this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld();
  }
  private gestures() {
    const el = this.canvas, live = new Map<number, { x: number; y: number }>(); let moved = 0, pinch = 0;
    const units = () => { const fw = Math.max(80, this.size.w - this.pad.l - this.pad.r); return Math.max(this.view.w, 0) / fw; };
    el.addEventListener('pointerdown', (e) => { live.set(e.pointerId, { x: e.clientX, y: e.clientY }); el.setPointerCapture(e.pointerId); moved = 0; });
    el.addEventListener('pointermove', (e) => { const p = live.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; if (live.size === 2) { const [a, b] = [...live.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) this.goal.w *= pinch / d; pinch = d; } moved += Math.hypot(dx, dy); if (moved > 5) { this.dragging = true; this.free = performance.now(); const u = units(); this.goal.x -= dx * u; this.goal.z -= (dy * u) / Math.sin(PITCH); this.view.x = this.goal.x; this.view.z = this.goal.z; } this.clamp(); });
    const up = (e: PointerEvent) => { if (!live.delete(e.pointerId)) return; pinch = 0; if (moved <= 5 && e.type === 'pointerup') this.tap(e); if (!live.size) this.dragging = false; }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => { if (!e.ctrlKey && Math.abs(e.deltaY) < 1) return; e.preventDefault(); this.goal.w *= Math.exp(e.deltaY * 0.0012); this.free = performance.now(); this.clamp(); }, { passive: false });
  }
  private tap(e: PointerEvent) {
    const b = this.canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; let best: { d: number; p: Pick } | null = null; const near = (v: V3, reach: number, p: Pick) => { const s = this.project(v), d = Math.hypot(s.x - x, s.y - y); if (d < reach && (!best || d < best.d)) best = { d, p }; };
    for (const s of this.pins.values()) near([s.o.position.x, s.o.position.y, s.o.position.z], 40, { kind: 'story', id: s.pin.id }); for (const a of this.actors.values()) near([a.x, height(a.x, a.z) + 0.8, a.z], 32, { kind: 'person', id: a.p.id }); if (best) return this.onPick((best as { p: Pick }).p);
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((x / b.width) * 2 - 1, 1 - (y / b.height) * 2), this.cam); const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.3), new THREE.Vector3()); if (!hit) return; let l: LocationId | null = null, d = 4.6; for (const [k, p] of Object.entries(PLACE)) { const q = Math.hypot(hit.x - p.x, hit.z - p.z); if (q < d) { d = q; l = k as LocationId; } } if (l) this.onPick({ kind: 'place', id: l });
  }
  private project([x, y, z]: V3) { const v = new THREE.Vector3(x, y, z).project(this.cam); return { x: (v.x * 0.5 + 0.5) * this.size.w, y: (-v.y * 0.5 + 0.5) * this.size.h }; }
  private loop(now: number) {
    this.raf = requestAnimationFrame(this.loop); const still = !this.dragging && Math.abs(this.goal.x - this.view.x) + Math.abs(this.goal.z - this.view.z) + Math.abs(this.goal.w - this.view.w) < 0.04;
    this.skip = still && !this.skip && now - this.last < 28; if (this.skip) return; const dt = Math.min(0.1, (now - this.last) / 1000); // half rate while nothing pans: a desk toy should not drain a battery
    this.last = now; this.step(dt); this.r.render(this.scene, this.cam);
    if (dt > (still ? 0.045 : 0.03)) this.slow++; else this.slow = Math.max(0, this.slow - 2); if (this.slow > 90 && this.dpr > 1) { this.dpr = Math.max(1, this.dpr - 0.5); this.slow = 0; this.resize(); } // keep it smooth before keeping it sharp
  }
  private step(dt: number) {
    this.t += dt; uniforms.uTime.value = this.still ? 0 : this.t; const e = 1 - Math.exp(-dt * 3.2);
    if (Math.abs(this.want - this.hour) > 1e-4) { let d = this.want - this.hour; if (d < -12) d += 24; if (d > 12) d -= 24; this.hour = (this.hour + (Math.abs(d) > 0.4 ? d * Math.min(1, dt * 1.6) : d) + 24) % 24; this.light(this.hour); }
    if (!this.dragging) for (const k of ['x', 'z', 'w'] as const) this.view[k] += (this.goal[k] - this.view[k]) * e; this.place();
    for (const a of this.actors.values()) this.animate(a, dt); const flip = this.t * 1.0;
    for (const s of this.pins.values()) { const p = PLACE[s.pin.at], n = [...this.pins.values()].filter((o) => o.pin.at === s.pin.at).indexOf(s), [ox, oy, oz] = PIN[s.pin.at], x = p.x + ox + n * 1.25, z = p.z + oz - n * 0.2; s.o.position.set(x, height(x, z) + oy + (this.still ? 0 : Math.sin(flip * 1.6 + n) * 0.12), z); s.o.rotation.y = this.still ? 0.2 : Math.sin(flip * 0.7 + n) * 0.5; s.o.scale.setScalar(s.pin.mine ? 1.2 : 1); this.pin(s.el, [x, height(x, z) + oy + 0.72, z], true); }
    for (const [k, m] of this.marks) { const q = Math.min(1, (performance.now() - m.born) / 1400), g = 1 - (1 - q) ** 3, pop = q < 1 ? g * (1 + Math.sin(q * Math.PI) * 0.18) : 1; m.g.scale.setScalar(Math.max(0.001, pop)); if (m.halo) { m.halo.material.opacity = (0.12 + uniforms.uGlow.value * 0.62) * g; } if (!this.still) { if (k === 'square_lantern') m.g.rotation.z = Math.sin(this.t * 0.9) * 0.06; m.spin.forEach((o, i) => { o.position.y = -0.06 + Math.sin(this.t * 1.1 + i) * 0.015; o.rotation.y += dt * 0.05 * (i % 2 ? 1 : -1); }); } const p = MARK_AT[k as keyof typeof MARK_AT]; this.pin(m.el, [p[0], p[1] + (k === 'square_lantern' ? 0 : 0.5), p[2]], true); }
    const below = [...this.actors.values()].filter((a) => a.tag.style.visibility !== 'hidden').map((a) => this.project([a.x, height(a.x, a.z) - 0.05, a.z + 0.2])).sort((a, b) => a.y - b.y); // names win over signposts
    for (const [l, el] of this.placeTags) { const p = PLACE[l]; const at: V3 = [p.x, height(p.x, p.z) - 0.2, p.z + (l === 'square' ? 3.4 : 1.75)], q = this.project(at); let y = q.y; for (const o of below) if (Math.abs(o.x - q.x) < 64 && o.y + 24 > y && o.y < y + 28) y = o.y + 26; this.pin(el, at, true, true, y - q.y); }
    if (performance.now() >= this.tidied) { this.tidied = performance.now() + 200; this.tidy(); }
    if (!this.still) { for (const m of this.smoke) { const u = m.userData as any, q = (this.t * 0.16 + u.o) % 1; m.position.set(u.x + Math.sin(q * 4 + u.o * 9) * 0.22 + q * 0.5, u.y + q * 2.0, u.z); m.scale.setScalar(0.45 + q * 1.5); (m.material as THREE.MeshStandardMaterial).opacity = 0.5 * Math.sin(q * Math.PI); } for (const b of this.bugs) { b.a += dt; const u = b.o.userData as any; b.o.position.set(u.x + Math.sin(b.a * 0.5) * 1.6, 0.9 + Math.sin(b.a * 1.7) * 0.35, u.z + Math.cos(b.a * 0.37) * 1.2); b.o.rotation.y = b.a * 0.5; b.o.children.forEach((w, i) => { w.rotation.y = (i ? 1 : -1) * (0.3 + Math.abs(Math.sin(b.a * 9)) * 0.9); }); b.o.visible = uniforms.uGlow.value < 0.5; } } else for (const m of this.smoke) (m.material as THREE.MeshStandardMaterial).opacity = 0;
  }
  private spots = new Map<HTMLElement, { x: number; y: number; w: number; h: number; below: boolean; on: boolean }>(); private tidied = 0;
  /**
   * Words must stay readable. Every fifth of a second the labels are laid out by importance (you, your story, neighbours
   * nearest to the middle, then signposts) and whoever would cover someone more important keeps quiet until there is room.
   */
  private tidy() {
    const me = [...this.actors.values()].find((a) => a.p.me), mid = me ? this.project([me.x, 0, me.z]) : { x: this.size.w / 2, y: this.size.h / 2 }, near = (a: Actor) => { const s = this.spots.get(a.tag); return s ? Math.hypot(s.x - mid.x, s.y - mid.y) - (a.p.role ? 60 : 0) - (a.tag.classList.contains('shy') ? 0 : 14) : 1e9; };
    const people = [...this.actors.values()].filter((a) => !a.p.me).sort((a, b) => near(a) - near(b)).map((a) => a.tag), pins = [...this.pins.values()].sort((a, b) => Number(!!b.pin.mine) - Number(!!a.pin.mine)).map((p) => p.el), order = [...(me ? [me.tag] : []), ...pins, ...people, ...this.placeTags.values()], taken: number[][] = [];
    for (const el of this.spots.keys()) if (!el.isConnected) this.spots.delete(el); for (const el of order) { const s = this.spots.get(el); if (s) { s.w = el.offsetWidth; s.h = el.offsetHeight; } }
    for (const el of order) { const s = this.spots.get(el); if (!s || !s.on) continue; const l = s.x - s.w / 2 - 2, t = s.below ? s.y : s.y - s.h, r = l + s.w + 4, b = t + s.h + 1, shy = t < this.pad.t - 8 || taken.some(([a, c, d, e]) => l < d! && r > a! && t < e! && b > c!); if (!shy) taken.push([l, t, r, b]); if (el.classList.contains('shy') !== shy) el.classList.toggle('shy', shy); }
  }
  private pin(el: HTMLElement, at: V3, on: boolean, below = false, drop = 0) {
    const p = this.project(at); p.y += drop; let s = this.spots.get(el); if (!s) this.spots.set(el, (s = { x: 0, y: 0, w: 0, h: 0, below, on: false })); const out = p.x < 0 || p.y < -40 || p.x > this.size.w || p.y > this.size.h + 40;
    if (!out && s.w) { p.x = Math.min(Math.max(p.x, s.w / 2 + 6), this.size.w - s.w / 2 - 6); if (el.classList.contains('story')) p.y = Math.max(p.y, this.pad.t + s.h + 4); } s.x = p.x; s.y = p.y; s.on = on && !out; el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,${below ? '0' : '-100%'})`; const v = on && !out ? '' : 'hidden'; if (el.style.visibility !== v) el.style.visibility = v; }
  private animate(a: Actor, dt: number) {
    const { f, p } = a, now = this.now(); let moving = false, dir = a.face;
    if (p.path && p.path.length > 1 && now < p.arrive) { const legs = p.path.length - 1, u = THREE.MathUtils.clamp((now - p.started) / (p.arrive - p.started), 0, 1) * legs, i = Math.min(legs - 1, Math.floor(u)), c = roads.get(`${p.path[i]}>${p.path[i + 1]}`)!, q = c.getPointAt(Math.min(1, u - i)), side = ((p.seed % 7) - 3) * 0.09, tan = c.getTangentAt(Math.min(1, u - i)); const gx = q.x - tan.z * side, gz = q.z + tan.x * side, k = 1 - Math.exp(-dt * 5), dx = (gx - a.x) * k, dz = (gz - a.z) * k; a.x += dx; a.z += dz; dir = Math.atan2(tan.x, tan.z); moving = true; }
    else { const [gx, gz] = p.path ? [PLACE[p.path[p.path.length - 1]].x, PLACE[p.path[p.path.length - 1]].z] : [a.tx, a.tz], d = Math.hypot(gx - a.x, gz - a.z); if (d > 0.04) { const s = Math.min(d, dt * Math.max(1.3, d * 0.8)); a.x += ((gx - a.x) / d) * s; a.z += ((gz - a.z) / d) * s; dir = Math.atan2(gx - a.x, gz - a.z); moving = d > 0.12; } else dir = p.me ? 0.15 : 0.2 + Math.sin(p.seed) * 0.55 + (this.still ? 0 : Math.sin(this.t * 0.23 + a.phase) * 0.35); }
    let turn = ((dir - a.face + Math.PI * 3) % (Math.PI * 2)) - Math.PI; if (turn < -Math.PI) turn += Math.PI * 2; a.face += turn * (1 - Math.exp(-dt * 7)); a.walk += ((moving ? 1 : 0) - a.walk) * (1 - Math.exp(-dt * 9)); a.fade = Math.min(1, a.fade + dt * 1.8);
    const t = this.still ? 0 : this.t + a.phase, w = a.walk, stride = this.still ? 0 : this.t * 8.2 + a.phase, hop = Math.abs(Math.sin(stride)) * w, talking = this.t < a.talk && !this.still, nod = talking ? Math.sin(this.t * 13) : 0, rest = !moving && p.doing === 'rest', dig = !moving && p.doing === 'gather', breathe = Math.sin(t * 1.9) * 0.012 * (1 - w), born = 1 - (1 - a.fade) ** 3;
    f.root.position.set(a.x, height(a.x, a.z) + hop * 0.17 * SCALE - (rest ? 0.12 * SCALE : 0), a.z); f.root.rotation.set(0, a.face, 0); f.root.scale.setScalar(SCALE * Math.max(0.01, born) * (p.ghost ? 1.18 : 1)); const land = w * Math.max(0, 0.5 - Math.abs(Math.sin(stride))) * 0.12; f.body.scale.set(1 + land - breathe * 0.5, 1 - land + breathe + (talking ? nod * 0.018 : 0), 1 + land - breathe * 0.5);
    f.body.rotation.set(w * 0.1 + (dig ? 0.42 + Math.sin(t * 5) * 0.12 : 0), 0, Math.sin(stride) * 0.09 * w); f.head.rotation.set((rest ? 0.28 : 0) + nod * 0.06 - (dig ? 0.1 : 0) - w * 0.06, (1 - w) * Math.sin(t * 0.47) * 0.22, (1 - w) * Math.sin(t * 0.61) * 0.05 + nod * 0.03); const swing = Math.sin(stride) * 0.75 * w;
    f.arms[0].rotation.set(swing + (dig ? -0.9 + Math.sin(t * 5) * 0.4 : 0), 0, -0.12 - (talking ? 0.35 + nod * 0.2 : 0)); f.arms[1].rotation.set(-swing + (dig ? -0.9 - Math.sin(t * 5) * 0.4 : 0), 0, 0.12 + (talking ? 0.5 - nod * 0.3 : 0)); f.legs[0].rotation.x = -swing * 0.9 - (rest ? 1.35 : 0); f.legs[1].rotation.x = swing * 0.9 - (rest ? 1.35 : 0); if (f.tail) f.tail.rotation.y = Math.sin(t * (talking ? 7 : 1.6)) * (talking ? 0.4 : 0.2);
    a.blink -= dt; const shut = rest || (!this.still && a.blink < 0.12); f.eyes.visible = !shut; f.lids.visible = shut; if (a.blink < 0) a.blink = 2.2 + ((p.seed ^ (this.t * 97)) & 255) / 80;
    const top = height(a.x, a.z) + f.height * SCALE + hop * 0.17, near = this.view.w < 26; this.pin(a.tag, [a.x, height(a.x, a.z) - 0.05, a.z + 0.2], !p.ghost && (p.me || near || !!a.bubble), true); a.tag.style.zIndex = p.me ? '3' : '2'; if (a.bubble) { if (this.t > a.until) { a.bubble.remove(); a.bubble = null; } else { this.pin(a.bubble, [a.x, top + 0.22, a.z], true); a.bubble.style.opacity = String(Math.min(1, (a.until - this.t) * 3)); } }
  }
}
const SCALE = 1.12, PIN: Record<LocationId, V3> = { square: [2.0, 3.0, -2.4], cafe: [-2.4, 3.0, -1.3], garden: [-1.7, 2.6, -1.5], woods: [0.4, 2.8, -1.6], home: [1.8, 2.6, -1.0] };
/** The desk itself: pale oak by day, a pool of lamplight in the dark by night. */
function deskMaterial() {
  return new THREE.ShaderMaterial({ uniforms: { uTop: { value: new THREE.Color() }, uNight: { value: 0 } }, vertexShader: 'varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}',
    fragmentShader: `varying vec3 w;uniform vec3 uTop;uniform float uNight;float h(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
void main(){vec2 q=vec2(w.x*.07,w.z*.9);float g=n(q+n(q*vec2(1.,.35))*2.5)*.55+n(q*vec2(2.,5.))*.3+n(q*vec2(6.,17.))*.15;float board=smoothstep(.0,.05,abs(fract(w.z/9.5+.21)-.5)*2.-.0)*.5+.5;float d=length((w.xz-vec2(0.,1.))/vec2(30.,24.));vec3 c=uTop*(1.+(g-.5)*mix(.13,.22,uNight));c*=mix(1.,.93,1.-board);c+=vec3(.075,.042,.018)*uNight*exp(-d*d*2.2);c*=1.-mix(.16,.35,uNight)*smoothstep(.6,1.9,d);gl_FragColor=vec4(c,1.);
#include <colorspace_fragment>
}` });
}
function haloTexture() { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d', { willReadFrequently: true })!, g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(0.25, 'rgba(255,255,255,.36)'); g.addColorStop(0.6, 'rgba(255,255,255,.09)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t; }
export { POND };
