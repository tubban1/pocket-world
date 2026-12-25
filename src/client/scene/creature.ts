import * as T from 'three';
import { SKINS, type Genome, type Motion, type Skin } from '../../world/genome.ts';
import { build, glowOf, type Body } from '../../render/body.ts';
import { TALL } from '../../render/land.ts';
import { surface, vec, type Light, type Uniforms } from './light.ts';

export const skinId = (s: Skin) => SKINS.indexOf(s);
export const BAKED = { BAKED: '' };
const MOTION: Record<Motion, number> = { still: 0, sway: 1, drift: 2, pulse: 3, flutter: 4, coil: 5, stride: 6, orbit: 7 };
/** Bodies that never touch the ground, and how high they hang, in body heights. */
const HOVER: Partial<Record<Genome['form'], number>> = { medusa: 0.12, moth: 0.35, whale: 0.55, wisp: 0.18 };

const VERT = /* glsl */ `in vec3 aColor; in vec4 aInfo; in vec2 aTex;
#ifdef BAKED
in float aSkin; flat out float vSkin;
#endif
#ifdef FLORA
in vec2 aPlant; out float vTint; uniform vec4 uFocus; uniform float uReach;
#endif
#ifdef ALIVE
in vec3 aRoot; uniform float uGrow; uniform int uMotion;
#endif
uniform float uSway, uPhase; out vec3 vC, vN, vW, vP; out vec4 vI; out vec2 vT; out float vG;
void main(){ vec3 p=position, n=normal; float w=aInfo.w; vG=1.; vP=position; vC=aColor; vI=aInfo; vT=aTex;
#ifdef ALIVE
  float g=clamp((uGrow*1.35-aInfo.z*.85)/.5,0.,1.); float e=1.-pow(1.-g,3.); e+=sin(g*3.1416)*.16*(1.-g); p=mix(aRoot,p,e); vG=g; float t=uTime*1.15+uPhase;
  if(uMotion==3){ float s=sin(t*1.7-p.y*.5); p.xz*=1.+.07*s*(.4+w); p.y+=.05*s; } else if(uMotion==4&&aTex.x>=2.){ float s=sin(t*7.)*.42*w; float c0=cos(s), s0=sin(s)*sign(p.x+1e-3); p.xy=vec2(p.x*c0-p.y*s0*.25,p.y+abs(p.x)*s*.55); } else if(uMotion==5){ p.x+=sin(t*1.4+p.y*1.7)*.13*(.3+w); p.z+=cos(t*1.2+p.y*1.4)*.1*(.3+w); }
  float a=(uMotion==0?.2:uMotion==1?1.25:.85)*uSway; p.x+=sin(t*.9+position.y*.8+position.z*.9)*.11*w*a; p.z+=cos(t*.74+position.y*.7+position.x*.9)*.11*w*a; p.y+=sin(t*1.1+position.x*1.3+position.z)*.05*w*a;
#endif
#ifdef FLORA
  vTint=aPlant.x; float t2=uTime*1.1+aPlant.y; float gust=.6+.7*sin(uTime*.35+instanceMatrix[3].x*.4+instanceMatrix[3].z*.3); p.x+=sin(t2+position.y)*.13*w*uSway*gust; p.z+=cos(t2*.8+position.y)*.1*w*uSway*gust; if(uFocus.w>.01){ vec3 o=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz-cameraPosition, l=uFocus.xyz-cameraPosition; float len=length(l), al=dot(o,l/len), off=length(o-l/len*al), need=uReach*clamp(al/len,0.,1.)+.15+1.3*(1.-smoothstep(.55,1.,al/len)); float front=(1.-smoothstep(len*.9,len*1.02,al))*(1.-smoothstep(need,need+.5,off)); p*=1.-front*uFocus.w*.94; } vec4 q=modelMatrix*instanceMatrix*vec4(p,1.); vN=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*n);
#else
#ifdef BAKED
  vSkin=aSkin; vec3 u0=normalize(position), sd=normalize(cross(u0,vec3(.3,1.,.2))); p+=sd*sin(uTime*.8+dot(position,vec3(1.3,.7,1.9)))*.035*w*uSway;
#endif
  vec4 q=modelMatrix*vec4(p,1.); vN=normalize(mat3(modelMatrix)*n);
#endif
  vW=q.xyz; gl_Position=projectionMatrix*viewMatrix*q; }`;
const FRAG = /* glsl */ `in vec3 vC, vN, vW, vP; in vec4 vI; in vec2 vT; in float vG;
#ifdef BAKED
flat in float vSkin;
#define SKIN int(vSkin+.5)
#else
uniform int uSkin;
#define SKIN uSkin
#endif
#ifdef FLORA
in float vTint;
#endif
#if defined(FLORA) || defined(BAKED)
#define YIELDS
uniform vec4 uFocus; uniform float uReach;
#endif
#ifdef ALIVE
uniform vec3 uLightC; uniform vec4 uOdd; uniform float uAwake, uGrow, uPick, uRadius;
#endif
void main(){
#ifdef ALIVE
  if(vG<=.002) discard;
#endif
#ifdef YIELDS
  // A long leaf can cross the picture from a root well outside it: whatever still covers the creature is stippled away.
  if(uFocus.w>.01){ vec3 o=vW-cameraPosition, l=uFocus.xyz-cameraPosition; float len=length(l), al0=dot(o,l/len), need=uReach*clamp(al0/len,0.,1.); float hide=uFocus.w*(1.-smoothstep(len*.82,len*.94,al0))*(1.-smoothstep(need,need*1.25+.12,length(o-l/len*al0))); if(hide>fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))) discard; }
#endif
  int sk=SKIN; vec3 up=normalize(vW), v=normalize(cameraPosition-vW), n=normalize(vN); if(dot(n,v)<0.) n=-n;
  vec3 al=vC; float glow=vI.x, op=vI.y, spec=.1, pw=16., rim=.4, wrap=.3, heat=0.;
  if(sk==0){ spec=.75; pw=70.; rim=1.15; wrap=.6; al*=.9+.25*n3(vP*5.); } else if(sk==1){ spec=1.4; pw=130.; rim=1.35; wrap=.35; } else if(sk==2){ rim=.25; float b=n3(vec3(vT.x*22.,vT.y*3.4,vP.y*1.5)); al*=.6+.65*b; } else if(sk==3){ rim=.22; wrap=.15; al*=.68+.5*fbm(vP*3.4); }
  else if(sk==4){ spec=.03; rim=.9; wrap=.45; al*=.84+.3*n3(vP*11.); } else if(sk==5){ spec=1.3; pw=46.; rim=.6; wrap=.1; } else if(sk==6){ rim=.7; wrap=.5; al*=.74+.42*n3(vec3(vT.x*42.,vT.y*6.,1.)); } else if(sk==7){ float b=fbm(vP*2.6+vec3(0.,-uTime*.12,0.)); heat=smoothstep(.82,.98,1.-abs(b*2.-1.)); al*=.42+.5*b; rim=.55; }
  else if(sk==8){ spec=0.; rim=.8; wrap=.85; al=mix(al,vec3(1.),.25)*(.82+.3*fbm(vP*2.2)); } else { vec2 s=vec2(vT.x*18.,vT.y*26.); s.x+=.5*mod(floor(s.y),2.); vec2 c=fract(s)-vec2(.5,0.); float d=length(c*vec2(1.,.75)); al*=1.15-.55*smoothstep(.42,.72,d); spec=.7; pw=34.; rim=.5; }
  float fr=pow(1.-max(dot(n,v),0.),2.6);
#ifdef FLORA
  al*=.78+.5*vTint; al=mix(al,al.gbr,.12*step(.8,vTint));
#endif
#ifdef ALIVE
  if(uOdd.x>.5&&n3(vP*8.)>.66) al=mix(al,uLightC*1.1,.6);
  if(uOdd.y>.5){ float l=1.-abs(fbm(vP*1.5)*2.-1.); glow+=smoothstep(.9,.985,l)*(.7+.5*sin(uTime*1.4-vP.y*2.)); }
  if(uOdd.w>.5) al=al*.3+.72*(.5+.5*cos(6.2831*(fr*1.2+vP.y*.16+uTime*.03+vec3(0.,.33,.67))));
  glow*=mix(.12,1.,uAwake)*(.86+.14*sin(uTime*1.3+vP.y)); al*=mix(.5,1.,uAwake);
#endif
  glow+=heat*.9; float nl=dot(n,uSun), sh=lit(vW,n), d=max(0.,(nl+wrap)/(1.+wrap)), thru=op<.99?(.4*max(0.,-nl)+.18):.0;
#ifdef FLORA
  float foot=.55+.45*smoothstep(0.,.5,vP.y);
#else
  float foot=1.;
#endif
  vec3 amb=mix(uBounce,uAmb,dot(n,up)*.5+.5)*foot;
#ifdef ALIVE
  // A soft white light travels with the viewer: whatever the weather, an orange cat looks orange.
  amb=mix(amb,vec3(dot(amb,vec3(.3,.55,.15))*1.1),.6)+vec3(.5,.48,.45)*pow(max(dot(n,normalize(v+up*.7)),0.),1.3)*(1.-.65*d*sh);
#endif
  vec3 c=al*(amb+uSunC*(d*mix(.12,1.,sh)+thru*(.4+.6*sh))); vec3 hv=normalize(uSun+v); c+=uSunC*spec*pow(max(dot(n,hv),0.),pw)*sh;
  if(sk==5){ vec3 r=reflect(-v,n); c+=al*skyward(r,up)*1.4+skyward(r,up)*fr*.6; } else if(sk<=1){ vec3 r=reflect(-v,n); c+=skyward(r,up)*(sk==1?.32:.16)*(.25+fr); } c+=fr*rim*(uRim*mix(.14,.42,smoothstep(.02,.3,dot(al,vec3(.3,.55,.15))))+al*.5)*(.35+.65*sh);
#ifdef ALIVE
  if(uOdd.z>.5){ vec3 r=refract(-v,n,.8), s=r*9.+uOdd.z; float st=smoothstep(.80,.92,n3(s*4.)); vec3 neb=mix(vec3(.02,.03,.12),uLightC*.5,fbm(s*.6)*fbm(s*.35+4.)); c=mix(neb*1.2+st*2.,c,.12)+fr*uRim*.8; }
  c+=(al*.5+uLightC*(.8+.75*pow(1.-fr,3.)*glow))*glow*1.05; float edge=smoothstep(.0,.55,vG)*(1.-smoothstep(.55,1.,vG)); c+=uLightC*edge*1.15*(1.-step(1.,uGrow)); c+=uLightC*fr*uPick*.9;
#else
  c+=al*glow*1.9;
#endif
  c+=al*uFlash*.8; float a=op<.99?clamp(op+fr*.55+glow*.35,0.,1.):1.; O=vec4(mute(haze(c,vW)),a); }`;

export const creatureShader = (l: Light, o: { defines?: Record<string, string>; uniforms?: Uniforms } & Partial<T.ShaderMaterialParameters>) => surface(l, { side: T.DoubleSide, ...o, vertexShader: VERT, fragmentShader: FRAG, uniforms: { uPhase: { value: 0 }, uSway: { value: 1 }, ...o.uniforms } });
export function bodyGeometry(b: Body): T.BufferGeometry {
  const g = new T.BufferGeometry(), a = (n: string, x: Float32Array, k: number) => g.setAttribute(n, new T.BufferAttribute(x, k)); a('position', b.position, 3); a('normal', b.normal, 3); a('aColor', b.color, 3); a('aInfo', b.info, 4); a('aTex', b.tex, 2); a('aRoot', b.root, 3); g.setIndex(new T.BufferAttribute(b.index, 1)); return g;
}
/** Where the see-through triangles begin, so solid parts are drawn first and can be seen inside jelly and glass. */
function seam(b: Body) { for (let i = 0; i < b.index.length; i += 3) if (b.info[b.index[i] * 4 + 1] < 0.99) return i; return b.index.length; }

export class Creature {
  readonly root = new T.Group(); readonly hover = new T.Group(); readonly mesh: T.Mesh; readonly body: Body; readonly scale: number; readonly tall: number; readonly floats: number; readonly u: Uniforms; readonly triangles: number; private trash: { dispose(): void }[] = []; private phase: number; genome: Genome; size: number; private extras: T.Object3D[] = []; private sun: T.Mesh | null = null;
  constructor(l: Light, genome: Genome, detail: 0 | 1 | 2 = 2, size = TALL[genome.stature]) {
    this.genome = genome; this.size = size;
    const b = (this.body = build(genome, { detail })), odd = genome.mutations, has = (m: (typeof odd)[number]) => (odd.includes(m) ? 1 : 0); this.phase = (genome.seed % 628) / 100; this.scale = size / Math.max(b.high - b.low, b.radius * 1.15, 1.2); this.tall = (b.high - b.low) * this.scale; this.floats = (HOVER[genome.form] ?? 0) * this.tall + (has('weightless') ? 0.35 * this.tall : 0);
    const geo = bodyGeometry(b), cut = seam(b); this.u = { uSkin: { value: skinId(genome.skin) }, uGrow: { value: 1 }, uMotion: { value: MOTION[genome.motion] }, uPhase: { value: this.phase }, uLightC: { value: vec(glowOf(genome)) }, uOdd: { value: new T.Vector4(has('speckled'), has('veins'), has('starlit'), has('prismatic')) }, uAwake: { value: 1 }, uPick: { value: 0 }, uRadius: { value: b.radius } };
    const solid = creatureShader(l, { defines: { ALIVE: '' }, uniforms: this.u }), soft = creatureShader(l, { defines: { ALIVE: '' }, uniforms: this.u, transparent: true, depthWrite: true }); if (cut) geo.addGroup(0, cut, 0); if (cut < b.index.length) geo.addGroup(cut, b.index.length - cut, 1); this.trash.push(geo, solid, soft); this.triangles = b.index.length / 3;
    this.mesh = new T.Mesh(geo, [solid, soft]); this.mesh.scale.setScalar(this.scale); this.mesh.position.y = -b.low * this.scale; this.mesh.frustumCulled = false; this.mesh.renderOrder = cut < b.index.length ? 3 : 0; this.hover.add(this.mesh); this.root.add(this.hover);
    if (has('orbiters')) { const g = new T.IcosahedronGeometry(0.08 * size, 1), m = new T.ShaderMaterial({ uniforms: { c: this.u.uLightC }, vertexShader: 'varying vec3 n; void main(){ n=normalMatrix*normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'uniform vec3 c; varying vec3 n; void main(){ gl_FragColor=vec4(c*(1.1+.9*max(0.,normalize(n).z)),1.); }' }); this.trash.push(g, m); for (let i = 0; i < 4; i++) { const x = new T.Mesh(g, m); x.scale.setScalar(1 - i * 0.16); this.extras.push(x); this.hover.add(x); } }
    if (has('second_sun')) { const g = new T.SphereGeometry(0.17 * size, 20, 14), m = new T.ShaderMaterial({ vertexShader: 'varying vec3 n; void main(){ n=normalMatrix*normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec3 n; void main(){ float f=max(0.,normalize(n).z); gl_FragColor=vec4(mix(vec3(2.6,.9,.2),vec3(5.,4.,2.4),f*f),1.); }' }); this.trash.push(g, m); this.sun = new T.Mesh(g, m); this.sun.position.y = this.tall * 0.62; this.hover.add(this.sun); }
  }
  get middle() { return this.floats + this.tall * 0.5; }
  tick(t: number, still: boolean) {
    const m = this.genome.motion, p = this.phase, k = still ? 0 : 1; let y = this.floats, r = 0, tilt = 0; if (this.floats || m === 'drift' || m === 'orbit') y += Math.sin(t * 0.8 + p) * 0.05 * this.size * k + (this.floats ? 0 : 0.05 * this.size * k); if (m === 'orbit') r = t * 0.16 * k; else if (m === 'stride') { r = Math.sin(t * 0.21 + p) * 0.5 * k; tilt = Math.sin(t * 2.1 + p) * 0.03 * k; y += Math.abs(Math.sin(t * 2.1 + p)) * 0.03 * this.size * k; } else r = Math.sin(t * 0.17 + p) * 0.1 * k;
    this.hover.position.y = y; this.mesh.rotation.set(tilt, r, tilt * 0.6); this.extras.forEach((x, i) => { const a = t * (0.7 - i * 0.12) * (k || 0.0001) + i * 1.7, d = (0.62 + 0.13 * i) * this.size; x.position.set(Math.cos(a) * d, this.tall * (0.55 + 0.16 * Math.sin(a + i)), Math.sin(a) * d); }); if (this.sun) this.sun.scale.setScalar((1 + 0.05 * Math.sin(t * 2.3) * k) * Math.max(0.001, (this.u.uGrow.value - 0.6) / 0.4));
  }
  dispose() { this.trash.forEach((x) => x.dispose()); this.root.removeFromParent(); }
}
