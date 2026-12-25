import * as T from 'three';
import { R } from '../../render/land.ts';
import { surface, type Light } from './light.ts';

/** Everything that floats, falls or sparks. All motion happens on the graphics card from a time and a few random numbers. */
export type Drift = 'motes' | 'snow' | 'embers' | 'petals' | 'bubbles' | 'rain' | 'ash' | 'spores' | 'rings' | 'streaks' | 'spiral';
const KIND: Record<Drift, number> = { motes: 0, snow: 1, embers: 2, petals: 3, bubbles: 4, rain: 5, ash: 6, spores: 7, rings: 8, streaks: 9, spiral: 10 };
const V = /* glsl */ `in vec4 aR; in float aS; uniform float uSize, uPx, uReach, uTall, uT0, uSpin, uAmt; uniform int uKind; uniform vec3 uTo; out float vA, vL; out vec2 vDir; out vec3 vW;
void main(){ float t=uTime-uT0, life=fract(t*(.05+.09*aR.w)*(uKind==5||uKind==9?6.:uKind==2?2.2:1.)+aR.x); vec3 p; float s=1.; vec2 a=vec2(aR.y*6.2832,sqrt(aR.z)); vL=life; vA=smoothstep(0.,.12,life)*smoothstep(1.,.72,life);
  vec2 disc=vec2(cos(a.x),sin(a.x))*a.y*uReach;
  if(uKind==1||uKind==3||uKind==6){ p=vec3(disc.x,uTall*(1.-life),disc.y); float w=uKind==3?.35:.16; p.x+=sin(t*.8+aR.x*20.)*w; p.z+=cos(t*.66+aR.y*20.)*w; s=uKind==3?1.5:1.; }
  else if(uKind==2||uKind==4||uKind==7){ p=vec3(disc.x,uTall*life,disc.y); p.xz*=1.+life*.4; p.x+=sin(t*1.1+aR.x*20.)*.14; p.z+=cos(t*.9+aR.y*20.)*.14; s=uKind==4?1.3+life*.6:1.-life*.6; }
  else if(uKind==5){ p=vec3(disc.x,uTall*(1.-life),disc.y); s=1.5; }
  else if(uKind==9){ vec3 q=normalize(vec3(cos(a.x),.25+aR.z,sin(a.x))); vec3 d=normalize(vec3(-.7,-.55,.25)); p=q*uReach*(.9+.5*aR.w)+d*(life-.5)*uReach*1.5; s=2.6; vA*=step(.62,fract(aR.w*7.+floor(t*(.05+.09*aR.w)*6.+aR.x)*.37)); }
  else if(uKind==8){ float an=a.x+t*.5; p=vec3(cos(an)*uReach,uTall*(.3+.4*fract(aR.z*3.))+sin(an*2.)*.05,sin(an)*uReach); vA=.8; s=.8; }
  else if(uKind==10){ float k=clamp(t/uSpin-aR.x*.25,0.,1.); float an=a.x+k*9.; float r=uReach*(1.-k)*(.6+.4*aR.z); p=vec3(cos(an)*r,uTall*(1.-k)*(.2+aR.w)+uTall*.1,sin(an)*r); vA=smoothstep(0.,.1,k)*smoothstep(1.,.9,k); s=1.2; }
  else { p=vec3(disc.x,uTall*(.08+.9*aR.w),disc.y); p+=.3*vec3(sin(t*.31+aR.x*30.),sin(t*.43+aR.y*30.),cos(t*.27+aR.z*30.)); vA=.35+.65*pow(.5+.5*sin(t*1.3+aR.x*40.),3.); }
  vec4 w=modelMatrix*vec4(p,1.); vW=w.xyz; vec4 q=viewMatrix*w; gl_Position=projectionMatrix*q; vA*=step(aS,uAmt); gl_PointSize=clamp(uSize*s*(.55+.9*aR.w)*uPx/max(1.2,-q.z),0.,26.*uPx/900.+8.); vDir=vec2(aR.x,t);
}`;
const F = /* glsl */ `in float vA, vL; in vec2 vDir; in vec3 vW; uniform vec3 uC, uC2; uniform int uKind; uniform float uBright;
void main(){ vec2 c=gl_PointCoord*2.-1.; float a; vec3 col=mix(uC,uC2,fract(vDir.x*5.3));
  if(uKind==3||uKind==6){ float r=vDir.x*30.+vDir.y*(.6+vDir.x); vec2 d=vec2(c.x*cos(r)-c.y*sin(r),c.x*sin(r)+c.y*cos(r)); d.y*=1.9+sin(vDir.y*1.7+vDir.x*20.); a=smoothstep(1.,.72,length(d)); col*=uKind==6?.55:1.+.25*d.x; col*=(uAmb+uSunC*.6); }
  else if(uKind==4){ float d=length(c); a=smoothstep(1.,.9,d)*(.12+.88*smoothstep(.55,.95,d)); a+=.8*smoothstep(.3,.1,length(c-vec2(-.35,-.35))); }
  else if(uKind==5){ a=smoothstep(.09,.0,abs(c.x+c.y*.12))*smoothstep(1.,.2,abs(c.y))*.6; } else if(uKind==9){ vec2 d=vec2(c.x*.8+c.y*.6,-c.x*.6+c.y*.8); a=smoothstep(.08,.0,abs(d.y+.0))*smoothstep(1.,-.7,d.x); }
  else { float d=length(c); a=pow(max(0.,1.-d),2.4)+smoothstep(.34,.12,d)*.8; }
  a*=vA; if(a<.01) discard; O=vec4(mute(col*uBright),a); }`;
export interface CloudOptions { kind: Drift; n: number; size: number; reach: number; tall: number; color: readonly [number, number, number]; color2?: readonly [number, number, number]; bright?: number; spin?: number }
export class Particles {
  readonly points: T.Points; readonly u: Record<string, T.IUniform>; private geo = new T.BufferGeometry(); private mat: T.ShaderMaterial;
  constructor(l: Light, o: CloudOptions, seed = 1) {
    let s = seed * 7919 + 17; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return ((s >>> 8) & 0xffffff) / 0xffffff; }, a = new Float32Array(o.n * 4), b = new Float32Array(o.n); for (let i = 0; i < a.length; i++) a[i] = r(); for (let i = 0; i < o.n; i++) b[i] = i / o.n;
    this.geo.setAttribute('position', new T.BufferAttribute(new Float32Array(o.n * 3), 3)); this.geo.setAttribute('aR', new T.BufferAttribute(a, 4)); this.geo.setAttribute('aS', new T.BufferAttribute(b, 1)); const lit = o.kind === 'petals' || o.kind === 'ash' || o.kind === 'snow' || o.kind === 'rain';
    this.u = { uSize: { value: o.size }, uPx: { value: 900 }, uReach: { value: o.reach }, uTall: { value: o.tall }, uT0: { value: 0 }, uSpin: { value: o.spin ?? 3 }, uAmt: { value: 1 }, uKind: { value: KIND[o.kind] }, uTo: { value: new T.Vector3() }, uC: { value: new T.Vector3(...o.color) }, uC2: { value: new T.Vector3(...(o.color2 ?? o.color)) }, uBright: { value: o.bright ?? 1.6 } };
    this.mat = surface(l, { vertexShader: V, fragmentShader: F, transparent: true, depthWrite: false, blending: lit ? T.NormalBlending : T.AdditiveBlending, uniforms: this.u }); this.points = new T.Points(this.geo, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 6;
  }
  dispose() { this.geo.dispose(); this.mat.dispose(); this.points.removeFromParent(); }
}

/** A ring of light running outward over the ground: births, songs, impacts. */
export class Ripple {
  readonly mesh: T.Mesh; readonly u: { uK: T.IUniform<number>; uC: T.IUniform<T.Vector3>; uR: T.IUniform<number>; uN: T.IUniform<number>; uAt: T.IUniform<T.Vector3> }; private geo: T.BufferGeometry; private mat: T.ShaderMaterial;
  constructor(l: Light, at: T.Vector3, color: T.Vector3, reach: number, rings = 1) {
    this.u = { uK: { value: 0 }, uC: { value: color }, uR: { value: reach }, uN: { value: rings }, uAt: { value: at.clone().normalize() } }; this.geo = new T.SphereGeometry(R + 0.55, 64, 48);
    this.mat = surface(l, { transparent: true, depthWrite: false, depthTest: true, blending: T.AdditiveBlending, uniforms: this.u, vertexShader: 'out vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: /* glsl */ `in vec3 vP; uniform float uK,uR,uN; uniform vec3 uC,uAt; void main(){ float d=acos(clamp(dot(vP,uAt),-1.,1.))/uR; if(d>1.) discard; float x=fract(d*uN-uK); float w=smoothstep(.86,1.,x)*smoothstep(1.,.98,x)+pow(x,9.)*.25; if(uN<1.5){ w=exp(-pow((d-uK)/.045,2.))+.35*smoothstep(uK-.35,uK,d)*step(d,uK); } O=vec4(uC*w*(1.-d)*1.5,1.); }` });
    this.mesh = new T.Mesh(this.geo, this.mat); this.mesh.renderOrder = 5;
  }
  dispose() { this.geo.dispose(); this.mat.dispose(); this.mesh.removeFromParent(); }
}
