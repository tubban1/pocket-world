import * as T from 'three';
import type { Biome, Climate } from '../../world/elements.ts';
import { tidyPart, type Part } from '../../world/genome.ts';
import { build, type Body, type V } from '../../render/body.ts';
import { R, moodOf, plantGenome, shapeLand, sow, type Land, type Mood, type Place } from '../../render/land.ts';
import { surface, vec, type Light } from './light.ts';
import { BAKED, bodyGeometry, creatureShader, skinId } from './creature.ts';

const breathe = () => new Promise<void>((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
/** An even ball of triangles, `n` cuts along each edge of an icosahedron, with shared corners. */
const balls = new Map<number, { dirs: Float32Array; index: Uint32Array }>();
export function ball(n: number) {
  const known = balls.get(n); if (known) return known; const t = (1 + Math.sqrt(5)) / 2, P: V[] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]], F = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  const seen = new Map<number, number>(), dirs: number[] = [], index: number[] = [], id = (x: number, y: number, z: number) => { const l = Math.hypot(x, y, z); x /= l; y /= l; z /= l; const k = Math.round((x + 1) * 40000) * 6561000000 + Math.round((y + 1) * 40000) * 81000 + Math.round((z + 1) * 40000), q = seen.get(k); if (q !== undefined) return q; const i = dirs.length / 3; dirs.push(x, y, z); seen.set(k, i); return i; };
  for (let f = 0; f < 60; f += 3) { const [a, b, c] = [P[F[f]], P[F[f + 1]], P[F[f + 2]]], rows: number[][] = []; for (let i = 0; i <= n; i++) { const row: number[] = []; for (let j = 0; j <= n - i; j++) { const u = i / n, v = j / n, w = 1 - u - v; row.push(id(a[0] * w + b[0] * u + c[0] * v, a[1] * w + b[1] * u + c[1] * v, a[2] * w + b[2] * u + c[2] * v)); } rows.push(row); } for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) { index.push(rows[i][j], rows[i + 1][j], rows[i][j + 1]); if (j < n - i - 1) index.push(rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]); } }
  const out = { dirs: new Float32Array(dirs), index: new Uint32Array(index) }; balls.set(n, out); return out;
}

const LAND_V = /* glsl */ `in vec3 aColor; in vec4 aInfo; out vec3 vC, vN, vW; out vec4 vI;
void main(){ vC=aColor; vI=aInfo; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`;
const LAND_F = /* glsl */ `in vec3 vC, vN, vW; in vec4 vI; uniform float uLava, uRise;
void main(){ vec3 up=normalize(vW), n=normalize(vN), v=normalize(cameraPosition-vW); float near=1.-smoothstep(9.,30.,distance(cameraPosition,vW));
  vec3 q=vW*3.2; float g0=fbm(q); vec3 q2=vW*11.; float e=.35, h0=n3(q2); vec3 bump=vec3(n3(q2+vec3(e,0,0))-h0,n3(q2+vec3(0,e,0))-h0,n3(q2+vec3(0,0,e))-h0); n=normalize(n-bump*(.55*near+.22)*vI.w*(1.-vI.y));
  float slope=1.-clamp(dot(normalize(vN),up),0.,1.); vec3 al=vC*(.72+.5*g0); al*=1.-.42*smoothstep(.12,.5,slope); al=mix(al,al*vec3(1.12,1.02,.86),smoothstep(.55,.8,g0)); al*=mix(1.,.8+.4*n3(vW*34.),near*.8*(1.-vI.y));
  float ao=vI.z, nl=dot(n,uSun), sh=lit(vW,normalize(vN)), d=max(0.,(nl+.12)/1.12)*sh, fr=pow(1.-max(dot(n,v),0.),3.); vec3 hv=normalize(uSun+v);
  vec3 c=al*(mix(uBounce,uAmb,dot(n,up)*.5+.5)*ao*(.72+.28*sh)+uSunC*d); c+=uSunC*vI.y*sh*pow(max(dot(n,hv),0.),70.)*1.3; c+=vI.y*fr*skyward(reflect(-v,n),up)*.9; c+=fr*uAir*.32*(.35+.65*max(0.,nl+.4));
  float hot=vI.x; if(hot>.01){ float pulse=.72+.28*sin(uTime*.7+g0*12.); float crust=mix(1.,.35+.65*smoothstep(.3,.62,fbm(vW*4.+up*uTime*.05)),uLava), k=clamp(hot*crust*pulse,0.,1.2); vec3 gc=uLava>.5?mix(vec3(.32,.012,.0),vec3(1.7,.34,.03),smoothstep(.15,.75,k))+vec3(1.2,.95,.45)*pow(k,5.):mix(uGlowC,al*3.,.3)*(.4+1.2*k); c=mix(c,gc,clamp(hot*1.15,0.,1.)*mix(.55,.95,uLava)); }
  c+=al*uFlash*1.6; O=vec4(mute(haze(c,vW)),1.); }`;
const SEA_V = /* glsl */ `in float aDepth; uniform float uLevel, uSwell; out vec3 vW; out float vD;
void main(){ vec3 d=normalize(position); float w=sin(dot(d,vec3(11.,7.,5.))+uTime*.7)+sin(dot(d,vec3(-6.,12.,9.))-uTime*.53); float h=uLevel+uSwell*.12*w*.5+w*.012; vD=h-aDepth; vec4 p=modelMatrix*vec4(d*(${R.toFixed(1)}+h),1.); vW=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`;
const SEA_F = /* glsl */ `in vec3 vW; in float vD; uniform vec3 uDeep, uShallow; uniform int uKind;
void main(){ if(vD<-.03) discard; vec3 up=normalize(vW), v=normalize(cameraPosition-vW); float dist=distance(cameraPosition,vW), near=1.-smoothstep(10.,40.,dist);
  if(uKind==2){ vec3 q=vW*1.7; float a=fbm(q+vec3(0.,uTime*.06,0.)+n3(q*1.3)*1.4), crust=smoothstep(.44,.62,a), crack=1.-abs(n3(vW*4.4+a*2.)*2.-1.); vec3 hot=mix(uDeep,uShallow,smoothstep(.3,.56,a))*1.25+uGlowC*pow(crack,14.)*1.6; vec3 cool=vec3(.035,.018,.022)*(uAmb+uSunC*max(0.,dot(up,uSun))*lit(vW,up))*3.+uDeep*pow(crack,9.)*2.; vec3 c=mix(hot,cool,crust*.86); c=mix(c,vec3(1.9,.7,.16),smoothstep(.09,.0,vD)*.7); O=vec4(mute(haze(c,vW)),1.); return; }
  float t=uTime*(uKind==1?.12:.5); vec3 q=vW*2.6; float e=.22; float w0=n3(q+t*.5)+.5*n3(q*2.7-t); vec3 g=vec3(n3(q+vec3(e,0,0)+t*.5)+.5*n3((q+vec3(e,0,0))*2.7-t)-w0, n3(q+vec3(0,e,0)+t*.5)+.5*n3((q+vec3(0,e,0))*2.7-t)-w0, n3(q+vec3(0,0,e)+t*.5)+.5*n3((q+vec3(0,0,e))*2.7-t)-w0);
  vec3 n=normalize(up-g*(.34+.4*near)); float fr=.03+.97*pow(1.-max(dot(n,v),0.),4.2), sh=lit(vW,up); vec3 r=reflect(-v,n);
  float dep=smoothstep(0.,.85,vD); vec3 body=mix(uShallow,uDeep,dep); float dif=max(0.,dot(up,uSun)+.25)*.8; vec3 c=body*(uAmb*.9+uSunC*dif*(.35+.65*sh)+.12);
  c=mix(c,skyward(r,up)*1.15,fr*.85); vec3 hv=normalize(uSun+v); c+=uSunC*sh*(pow(max(dot(n,hv),0.),240.)*5.+pow(max(dot(n,hv),0.),26.)*.18);
  float lace=n3(vW*7.+t*.8)*.6+n3(vW*17.-t)*.4, edge=1.-smoothstep(0.,.13+.06*sin(uTime*.6+w0*5.),vD), band=smoothstep(.02,.0,abs(vD-.2-.03*sin(uTime*.5+w0*4.))-.012); float foam=clamp(edge*smoothstep(.28,.6,lace+edge*.35)+band*.35*smoothstep(.45,.6,lace),0.,1.);
  vec3 fc=uKind==0?mix(vec3(.9,.97,1.)*(uAmb+uSunC*.5*sh),uGlowC*1.1,.35):vec3(.95)*(uAmb+uSunC*.6*sh); c=mix(c,fc,foam*.8);
  float spark=smoothstep(.80,.9,n3(vW*5.+vec3(0.,t*.6,0.)))*smoothstep(.55,.75,n3(vW*21.)); c+=uGlowC*spark*(1.-dif*.75)*.9*(uKind==0?1.:.15); c+=uShallow*uFlash;
  O=vec4(mute(haze(c,vW)), clamp(.52+dep*.46+fr*.4+foam*.4,0.,1.)); }`;
const AIR_V = /* glsl */ `out vec3 vW,vN; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(w.xyz-(modelMatrix*vec4(0.,0.,0.,1.)).xyz); gl_Position=projectionMatrix*viewMatrix*w; }`;
/** Light through the air: brightest where the ray skims the ground, on the side the sun is. */
const AIR_F = /* glsl */ `in vec3 vW,vN; uniform vec3 uCenter; uniform float uSize, uTop, uK; void main(){ vec3 d=normalize(vW-cameraPosition), o=cameraPosition-uCenter; float b=dot(o,d), h=sqrt(max(0.,dot(o,o)-b*b)); float a=1.-smoothstep(uSize,uTop,h); a*=step(uSize*.985,h)>0.?1.:0.; vec3 p=normalize(o-b*d+1e-4); float s=dot(p,uSun)*.5+.5; vec3 c=mix(uAir*.5,uAir*1.1+uSunC*.22,smoothstep(.15,.95,s)); float back=pow(max(dot(d,uSun),0.),10.); O=vec4((c*(.12+.72*s*s)+uSunC*back*.45)*pow(a,3.2)*uK,1.); }`;

const landShader = (l: Light, lava: number) => surface(l, { vertexShader: LAND_V, fragmentShader: LAND_F, uniforms: { uLava: { value: lava } } });
const seaShader = (l: Light, solid: boolean, uniforms: T.ShaderMaterialParameters['uniforms']) => surface(l, { vertexShader: SEA_V, fragmentShader: SEA_F, transparent: !solid, uniforms });
const airShader = (l: Light, uK: number) => surface(l, { vertexShader: AIR_V, fragmentShader: AIR_F, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.BackSide, uniforms: { uCenter: { value: new T.Vector3() }, uSize: { value: R }, uTop: { value: R * 1.19 }, uK: { value: uK } } });
/** One empty stand-in for every kind of surface, so the graphics driver can start on all of them while the planet is still on its way. */
export function kit(l: Light, shadow: T.Material): T.Group {
  const g = new T.Group(), none = new T.BufferGeometry(), put = (m: T.Material, plant = false) => { const x = plant ? new T.InstancedMesh(none, m, 1) : new T.Mesh(none, m); x.frustumCulled = false; g.add(x); };
  put(landShader(l, 0)); put(seaShader(l, false, {})); put(airShader(l, 1)); put(creatureShader(l, { defines: BAKED })); put(creatureShader(l, { defines: { FLORA: '' } }), true); put(creatureShader(l, { defines: { ALIVE: '' } })); put(shadow); put(shadow, true); return g;
}

export interface GroundMesh { group: T.Group; land: Land; mood: Mood; heights: Float32Array; seaU: { uLevel: T.IUniform<number>; uSwell: T.IUniform<number> }; triangles: number; dispose: () => void; tune: (w: Climate) => Mood }
export interface GroundOptions { biome: Biome; look: number; regions: Place[]; climate: Climate; detail: number; plants: number; radius?: number; progress?: (p: number) => void; alive?: () => boolean }

/** Raises a planet a few milliseconds at a time, so the page never freezes while a world is being made. */
export async function raise(l: Light, o: GroundOptions): Promise<GroundMesh | null> {
  const land = shapeLand(o.biome, o.look, o.regions), { dirs, index } = ball(o.detail), n = dirs.length / 3, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), info = new Float32Array(n * 4), hs = new Float32Array(n), mood = moodOf(o.biome, o.climate); let since = performance.now();
  for (let i = 0; i < n; i++) { const d: V = [dirs[i * 3], dirs[i * 3 + 1], dirs[i * 3 + 2]], g = land.ground(d), r = R + g.h; hs[i] = g.h; pos[i * 3] = d[0] * r; pos[i * 3 + 1] = d[1] * r; pos[i * 3 + 2] = d[2] * r; col.set(g.color, i * 3); info[i * 4] = Math.min(1.2, g.glow); info[i * 4 + 1] = g.sheen; info[i * 4 + 3] = g.grain; if ((i & 127) === 0 && performance.now() - since > 14) { o.progress?.(i / n * 0.8); await breathe(); if (o.alive && !o.alive()) return null; since = performance.now(); } }
  // Hollows gather shade and ridges catch light: compare every corner with its neighbours, twice over.
  let avg = Float32Array.from(hs); for (let pass = 0; pass < 4; pass++) { const sum = new Float32Array(n), cnt = new Float32Array(n); for (let i = 0; i < index.length; i += 3) { const a = index[i], b = index[i + 1], c = index[i + 2]; sum[a] += avg[b] + avg[c]; sum[b] += avg[a] + avg[c]; sum[c] += avg[a] + avg[b]; cnt[a] += 2; cnt[b] += 2; cnt[c] += 2; } for (let i = 0; i < n; i++) sum[i] /= cnt[i]; avg = sum; } for (let i = 0; i < n; i++) info[i * 4 + 2] = Math.min(1.25, Math.max(0.35, 1 + (hs[i] - avg[i]) * 3.2));
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('aColor', new T.BufferAttribute(col, 3)); geo.setAttribute('aInfo', new T.BufferAttribute(info, 4)); geo.setIndex(new T.BufferAttribute(index, 1)); geo.computeVertexNormals();
  const group = new T.Group(), trash: { dispose(): void }[] = [geo], keep = <X extends { dispose(): void }>(x: X) => { trash.push(x); return x; }; await breathe(); if (o.alive && !o.alive()) return null;
  const ground = new T.Mesh(geo, keep(landShader(l, o.biome === 'volcanic' ? 1 : 0))); ground.name = 'land'; group.add(ground);
  const seaGeo = keep(new T.BufferGeometry()); seaGeo.setAttribute('position', new T.BufferAttribute(dirs, 3)); seaGeo.setAttribute('aDepth', new T.BufferAttribute(hs, 1)); seaGeo.setIndex(new T.BufferAttribute(index, 1)); seaGeo.boundingSphere = new T.Sphere(new T.Vector3(), R + 2);
  const seaU = { uLevel: { value: mood.sea.level }, uSwell: { value: 0 } }, sea = new T.Mesh(seaGeo, keep(seaShader(l, mood.sea.kind === 2, { ...seaU, uDeep: { value: vec(mood.sea.deep) }, uShallow: { value: vec(mood.sea.shallow) }, uKind: { value: mood.sea.kind } }))); sea.name = 'sea'; sea.renderOrder = 2; group.add(sea);
  const airGeo = keep(new T.SphereGeometry(R * 1.2, 48, 32)), air = new T.Mesh(airGeo, keep(airShader(l, mood.airAmount))); air.name = 'air'; air.renderOrder = 4; group.add(air); o.progress?.(0.86); await breathe(); if (o.alive && !o.alive()) return null;

  // The things a place is known by become one mesh: cheap to draw however many there are.
  const up = new T.Vector3(0, 1, 0), q = new T.Quaternion(), q2 = new T.Quaternion(), m = new T.Matrix4(), p = new T.Vector3(), s = new T.Vector3(), tidy = (x: Partial<Part> & { shape: Part['shape'] }, i: number) => tidyPart(x, i), baked: { body: Body; m: T.Matrix4; skin: number }[] = []; let k = 0, triangles = index.length / 3 * 2;
  for (const x of land.statues) { const g = plantGenome(x, (o.look + k++ * 977) >>> 0, tidy), b = build(g, { detail: 1 }), size = x.size / Math.max(0.6, b.high - Math.max(0, b.low)), d = vec(x.dir), h = land.ground(x.dir).h + (x.lift ?? 0) - (x.sink ?? 0.12) * size; q.setFromUnitVectors(up, d); q2.setFromAxisAngle(up, x.turn); baked.push({ body: b, skin: skinId(x.skin), m: new T.Matrix4().compose(d.clone().multiplyScalar(R + h), q.clone().multiply(q2), new T.Vector3(size, size, size)) }); if (performance.now() - since > 14) { await breathe(); if (o.alive && !o.alive()) return null; since = performance.now(); } }
  if (baked.length) { const big = keep(bakeAll(baked)); triangles += big.index!.count / 3; const mesh = new T.Mesh(big, keep(creatureShader(l, { defines: BAKED, uniforms: { uSway: { value: 0.5 } } }))); mesh.name = 'statues'; group.add(mesh); }
  o.progress?.(0.93);
  if (o.plants) { const spots = sow(land, o.look, o.plants); land.species.forEach((sp, si) => { const mine = spots.filter((x) => x.species === si); if (!mine.length) return; const b = build(plantGenome(sp, o.look + si * 131, tidy), { detail: 0 }), geo2 = keep(bodyGeometry(b)), mesh = new T.InstancedMesh(geo2, keep(creatureShader(l, { defines: { FLORA: '' }, uniforms: { uSkin: { value: skinId(sp.skin) }, uSway: { value: sp.sway } } })), mine.length), unit = 1 / Math.max(0.6, b.high), tint = new Float32Array(mine.length * 2);
    mine.forEach((x, i) => { q.setFromUnitVectors(up, vec(x.dir)); q2.setFromAxisAngle(up, x.turn); const h = land.ground(x.dir).h; p.copy(vec(x.dir)).multiplyScalar(R + h - 0.02); s.setScalar(x.size * unit * 1.5); mesh.setMatrixAt(i, m.compose(p, q.clone().multiply(q2), s)); tint[i * 2] = x.tint; tint[i * 2 + 1] = x.turn; }); geo2.setAttribute('aPlant', new T.InstancedBufferAttribute(tint, 2)); mesh.frustumCulled = false; mesh.name = 'plants'; triangles += (b.index.length / 3) * mine.length; group.add(mesh); }); }
  o.progress?.(1);
  return { group, land, mood, heights: hs, seaU, triangles, dispose: () => { trash.forEach((x) => x.dispose()); group.traverse((x) => (x as T.InstancedMesh).isInstancedMesh && (x as T.InstancedMesh).dispose()); }, tune: (w) => { const x = moodOf(o.biome, w); seaU.uLevel.value = x.sea.level; return x; } };
}
/** Pour many bodies into one set of buffers, already standing where they belong. */
export function bakeAll(xs: { body: Body; m: T.Matrix4; skin: number }[]): T.BufferGeometry {
  const n = xs.reduce((a, x) => a + x.body.count, 0), t = xs.reduce((a, x) => a + x.body.index.length, 0), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), info = new Float32Array(n * 4), tex = new Float32Array(n * 2), skin = new Float32Array(n), idx = new Uint32Array(t), v = new T.Vector3(), nm = new T.Matrix3(); let a = 0, b = 0;
  for (const x of xs) { nm.getNormalMatrix(x.m); for (let i = 0; i < x.body.count; i++) { v.fromArray(x.body.position, i * 3).applyMatrix4(x.m).toArray(pos, (a + i) * 3); v.fromArray(x.body.normal, i * 3).applyMatrix3(nm).normalize().toArray(nor, (a + i) * 3); skin[a + i] = x.skin; info[(a + i) * 4 + 1] = 1; } col.set(x.body.color, a * 3); info.set(x.body.info, a * 4); for (let i = 0; i < x.body.count; i++) info[(a + i) * 4 + 1] = Math.max(info[(a + i) * 4 + 1], 0.86); tex.set(x.body.tex, a * 2); for (let i = 0; i < x.body.index.length; i++) idx[b + i] = x.body.index[i] + a; a += x.body.count; b += x.body.index.length; }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('aColor', new T.BufferAttribute(col, 3)); g.setAttribute('aInfo', new T.BufferAttribute(info, 4)); g.setAttribute('aTex', new T.BufferAttribute(tex, 2)); g.setAttribute('aSkin', new T.BufferAttribute(skin, 1)); g.setIndex(new T.BufferAttribute(idx, 1)); return g;
}
