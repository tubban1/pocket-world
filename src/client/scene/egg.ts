import * as T from 'three';
import { linear } from '../../render/body.ts';
import { surface, type Light } from './light.ts';

export interface EggLook { palette: [string, string, string]; elements: string[]; pattern: number; seed: number; size: number }
/** An egg shows its parent's colours and one of five shell patterns, and lets a little light through where something is moving. */
export const EGG_PATTERN = /* glsl */ `float shell(int k, vec2 u, vec3 p){ float r=0.; if(k==0) r= smoothstep(.45,.6,n3(p*3.2)); if(k==1){ float a=abs(fract(u.y*5.+.12*sin(u.x*25.13))-.5); r=smoothstep(.16,.1,a);} if(k==2){ vec2 g=vec2(u.x*12.,u.y*9.); g.x+=.5*mod(floor(g.y),2.); r=smoothstep(.34,.26,length(fract(g)-.5)); } if(k==3){ float a=1.-abs(fbm(p*1.9)*2.-1.); r=smoothstep(.86,.95,a); } if(k>3){ float a=fract(u.x*3.+u.y*2.2); r=smoothstep(.0,.06,a)*smoothstep(.42,.36,a); } return r; }`;
export class Egg {
  readonly root = new T.Group(); private trash: { dispose(): void }[] = []; private u; private mesh: T.Mesh; private phase: number; private cracked = -1;
  constructor(l: Light, look: EggLook) {
    this.phase = look.seed % 7; const pts = Array.from({ length: 33 }, (_, i) => { const t = i / 32, y = Math.cos(Math.PI * (1 - t)); return new T.Vector2(Math.sqrt(Math.max(0, 1 - y * y)) * (0.72 - 0.13 * y), y); }), g = new T.LatheGeometry(pts, 48), c = look.palette.map((x) => new T.Vector3(...linear(x)));
    this.u = { uA: { value: c[0] }, uB: { value: c[1] }, uC: { value: c[2] }, uPattern: { value: look.pattern % 5 }, uSeed: { value: (look.seed % 1000) / 37 }, uCrack: { value: 0 } };
    const m = surface(l, { transparent: true, uniforms: this.u, vertexShader: 'out vec3 vN,vW,vP; out vec2 vU; void main(){ vU=uv; vP=position; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }', fragmentShader: EGG_PATTERN + /* glsl */ `in vec3 vN,vW,vP; in vec2 vU; uniform vec3 uA,uB,uC; uniform int uPattern; uniform float uSeed,uCrack; void main(){ vec3 up=normalize(vW), v=normalize(cameraPosition-vW), n=normalize(vN); vec3 q=vP+uSeed; float k=shell(uPattern,vU,q); vec3 al=mix(mix(vec3(.93,.9,.86),uA,.42),mix(uB,uA,.25),k); al*=.86+.28*fbm(q*5.); float beat=pow(.5+.5*sin(uTime*2.1),6.)+.6*pow(.5+.5*sin(uTime*2.1-.9),10.);
      float sh=lit(vW,n), d=max(0.,(dot(n,uSun)+.35)/1.35), fr=pow(1.-max(dot(n,v),0.),2.4); vec3 c=al*(mix(uBounce,uAmb,dot(n,up)*.5+.5)+uSunC*d*mix(.2,1.,sh)); vec3 hv=normalize(uSun+v); c+=uSunC*.45*pow(max(dot(n,hv),0.),42.)*sh+fr*(uRim*.4+uC*.35); float core=pow(max(dot(n,v),0.),2.)*smoothstep(1.,-.5,vP.y); c+=uC*core*(.28+.6*beat); float line=1.-abs(n3(q*3.3)*2.-1.), cr=smoothstep(1.-.13*uCrack,1.,line)*step(.01,uCrack); c+=uC*cr*(3.+5.*uCrack); float gone=step(1.01,uCrack+n3(q*4.)*.9*step(1.,uCrack)); if(uCrack>1.&&gone>.5) discard; O=vec4(haze(c,vW),1.); }` });
    this.mesh = new T.Mesh(g, m); this.mesh.scale.setScalar(0.92); this.mesh.position.y = 0.86; this.root.add(this.mesh); this.trash.push(g, m);
  }
  crack(t: number) { this.cracked = t; }
  tick(t: number, still: boolean) { const a = this.cracked < 0 ? 0 : t - this.cracked, stir = still ? 0 : Math.max(0, Math.sin(t * 0.8 + this.phase)) ** 12 * 0.09 + (a > 0 && a < 1.4 ? 0.09 * a : 0); this.mesh.rotation.set(Math.sin(t * 17) * stir, 0.5, Math.cos(t * 19) * stir * 1.2); this.u.uCrack.value = a <= 0 ? 0 : Math.min(2, a / 1.1); if (a > 2.4) this.root.visible = false; }
  dispose() { this.trash.forEach((x) => x.dispose()); this.root.removeFromParent(); }
}
