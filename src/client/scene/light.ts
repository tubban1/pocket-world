import * as T from 'three';
import type { Mood } from '../../render/land.ts';

/** One set of lights shared by every surface on the planet, so nothing ever looks pasted in. */
export const vec = (v: readonly [number, number, number]) => new T.Vector3(v[0], v[1], v[2]);
/** Random values laid out so a single filtered read gives smooth 3D noise. */
function noiseTexture() {
  const n = 256, d = new Uint8Array(n * n * 4); let s = 1234567; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return (s >>> 24) & 255; };
  for (let i = 0; i < n * n; i++) { d[i * 4] = r(); d[i * 4 + 2] = r(); d[i * 4 + 3] = r(); } for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d[(y * n + x) * 4 + 1] = d[(((y - 239 + n * 4) % n) * n + ((x - 37 + n) % n)) * 4];
  const t = new T.DataTexture(d, n, n, T.RGBAFormat); t.wrapS = t.wrapT = T.RepeatWrapping; t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true; return t;
}
export type Uniforms = Record<string, T.IUniform>;
export function makeLight() {
  const u = {
    uTime: { value: 0 }, uNoise: { value: noiseTexture() }, uSun: { value: new T.Vector3(0.5, 0.6, 0.6) }, uSunC: { value: new T.Vector3(1, 1, 1) }, uAmb: { value: new T.Vector3() }, uBounce: { value: new T.Vector3() }, uRim: { value: new T.Vector3() }, uAir: { value: new T.Vector3() },
    uFog: { value: new T.Vector3(20, 40, 0.8) }, uGlowC: { value: new T.Vector3() }, uShadowM: { value: new T.Matrix4() }, uShadow: { value: null as T.Texture | null }, uSky0: { value: new T.Vector3() }, uSky1: { value: new T.Vector3() }, uSky2: { value: new T.Vector3() }, uFlash: { value: 0 }, uGrey: { value: 0 }, uFocus: { value: new T.Vector4(0, 0, 0, 0) }, uReach: { value: 1 },
  };
  const set = (m: Mood, sun: T.Vector3, dim = 1) => { u.uSun.value.copy(sun); u.uSunC.value.copy(vec(m.sun)).multiplyScalar(dim); u.uAmb.value.copy(vec(m.ambient)).multiplyScalar(0.35 + 0.65 * dim); u.uBounce.value.copy(vec(m.bounce)); u.uRim.value.copy(vec(m.rim)); u.uAir.value.copy(vec(m.air)); u.uFog.value.z = m.airAmount; u.uGlowC.value.copy(vec(m.sea.glow)); u.uSky0.value.copy(vec(m.sky[0])); u.uSky1.value.copy(vec(m.sky[1])); u.uSky2.value.copy(vec(m.sky[2])); };
  return { u, set };
}
export type Light = ReturnType<typeof makeLight>;

export const COMMON = /* glsl */ `
precision highp float; precision highp sampler2D;
uniform float uTime, uFlash, uGrey; uniform sampler2D uNoise, uShadow; uniform vec3 uSun, uSunC, uAmb, uBounce, uRim, uAir, uFog, uGlowC, uSky0, uSky1, uSky2; uniform mat4 uShadowM;
float n3(vec3 x){ vec3 p=floor(x), f=fract(x); f=f*f*(3.-2.*f); vec2 uv=p.xy+vec2(37.,239.)*p.z+f.xy; vec2 g=textureLod(uNoise,(uv+.5)/256.,0.).yx; return mix(g.x,g.y,f.z); }
float fbm(vec3 x){ return n3(x)*.55+n3(x*2.03+7.)*.28+n3(x*4.1+3.)*.17; }
float lit(vec3 w, vec3 n){ vec4 p=uShadowM*vec4(w+n*(.07+.1*(1.-abs(dot(n,uSun)))),1.); vec3 s=p.xyz*.5+.5; if(s.x<0.||s.x>1.||s.y<0.||s.y>1.) return 1.; float z=s.z-.0020-.0035*(1.-abs(dot(n,uSun))), k=1./2048., a=0.;
  a+=step(z,textureLod(uShadow,s.xy+vec2(-.7,-.35)*k,0.).r); a+=step(z,textureLod(uShadow,s.xy+vec2(.35,-.7)*k,0.).r); a+=step(z,textureLod(uShadow,s.xy+vec2(.7,.35)*k,0.).r); a+=step(z,textureLod(uShadow,s.xy+vec2(-.35,.7)*k,0.).r); return a*.25; }
vec3 skyward(vec3 d, vec3 up){ float h=dot(d,up); vec3 c=mix(uSky2,uSky1,smoothstep(-.06,.2,h)); return mix(c,uSky0,smoothstep(.1,.72,h)); }
vec3 haze(vec3 c, vec3 w){ float d=distance(w,cameraPosition), f=smoothstep(uFog.x,uFog.y,d)*uFog.z; vec3 v=normalize(w-cameraPosition); float s=pow(max(dot(v,uSun),0.),6.); return mix(c, uAir*.75+uSunC*.16*s, f*.62); }
vec3 mute(vec3 c){ return mix(c, vec3(dot(c,vec3(.3,.55,.15))), uGrey); }
`;
const basics = { glslVersion: T.GLSL3 } as const;
export const surface = (l: Light, o: { vertexShader: string; fragmentShader: string; uniforms?: Uniforms } & Omit<T.ShaderMaterialParameters, 'vertexShader' | 'fragmentShader' | 'uniforms'>) => new T.ShaderMaterial({ ...basics, ...o, uniforms: { ...l.u, ...o.uniforms }, vertexShader: COMMON.replace('precision highp float; precision highp sampler2D;', '') + o.vertexShader, fragmentShader: COMMON + 'out vec4 O;\n' + o.fragmentShader });
