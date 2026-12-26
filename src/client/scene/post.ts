import * as T from 'three';

/** Lens work: bright things bleed light, the top and bottom of the frame fall gently out of focus so a planet looks like something you could hold, and the colours are graded once at the end. */
export class Lens {
  private main: T.WebGLRenderTarget; private down: T.WebGLRenderTarget[] = []; private up: T.WebGLRenderTarget[] = []; private quad = new T.Mesh(new T.BufferGeometry()); private scene = new T.Scene(); private cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); private mats: Record<'down' | 'up' | 'out', T.RawShaderMaterial>; private renderer: T.WebGLRenderer; samples: number;
  /** How strongly the edges blur, where the sharp band sits (0 bottom, 1 top), how dark the corners are. */
  look = { blur: 1, focus: 0.5, vignette: 1, fade: 0 };
  constructor(renderer: T.WebGLRenderer, samples: number) {
    this.renderer = renderer; this.samples = samples; const g = this.quad.geometry; g.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); this.quad.frustumCulled = false; this.scene.add(this.quad); const v = 'precision highp float; in vec3 position; out vec2 u; void main(){ u=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }', m = (f: string, uniforms: Record<string, T.IUniform>) => new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: v, fragmentShader: 'precision highp float; precision highp sampler2D; in vec2 u; out vec4 O; ' + f, uniforms, depthTest: false, depthWrite: false });
    this.mats = {
      down: m('uniform sampler2D a; uniform vec2 px; void main(){ vec3 c=texture(a,u).rgb*4.; c+=texture(a,u+px).rgb+texture(a,u-px).rgb+texture(a,u+vec2(px.x,-px.y)).rgb+texture(a,u+vec2(-px.x,px.y)).rgb; O=vec4(min(c/8.,vec3(12.)),1.); }', { a: { value: null }, px: { value: new T.Vector2() } }),
      up: m('uniform sampler2D a,b; uniform vec2 px; uniform float k; void main(){ vec3 c=texture(b,u+vec2(-px.x*2.,0.)).rgb+texture(b,u+vec2(px.x*2.,0.)).rgb+texture(b,u+vec2(0.,px.y*2.)).rgb+texture(b,u+vec2(0.,-px.y*2.)).rgb; c+=2.*(texture(b,u+px).rgb+texture(b,u-px).rgb+texture(b,u+vec2(px.x,-px.y)).rgb+texture(b,u+vec2(-px.x,px.y)).rgb); O=vec4(mix(texture(a,u).rgb,c/12.,k),1.); }', { a: { value: null }, b: { value: null }, px: { value: new T.Vector2() }, k: { value: 0.6 } }),
      out: m(/* glsl */ `uniform sampler2D a,b1,b2,glow; uniform vec4 look; uniform vec2 size; uniform float t;
        vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); } float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
        void main(){ vec2 c=u-.5; float d=abs(u.y-look.y); float s=smoothstep(.2,.62,d)*look.x; vec3 x=texture(a,u).rgb; if(s>.01){ vec3 y=texture(b1,u).rgb, z=texture(b2,u).rgb; x=s<.5?mix(x,y,s*2.):mix(y,z,(s-.5)*2.); } vec3 g=texture(glow,u).rgb; x=mix(x,g,.1); x+=max(g-.55,0.)*.42; x*=1.-look.z*.5*smoothstep(.25,.95,length(c*vec2(1.,.92))*1.35);
          x=aces(x*.92); float l=dot(x,vec3(.25,.6,.15)); x=mix(vec3(l),x,1.12); x=mix(x,x*x*(3.-2.*x),.22); x=mix(x*12.92,1.055*pow(max(x,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,x)); x+=(h(u*size+t)-.5)*.018; O=vec4(x*(1.-look.w),1.); }`, { a: { value: null }, b1: { value: null }, b2: { value: null }, glow: { value: null }, look: { value: new T.Vector4() }, size: { value: new T.Vector2() }, t: { value: 0 } }),
    }; this.main = this.target(4, 4, true); Object.values(this.mats).forEach((x) => { const q = new T.Mesh(g, x); q.frustumCulled = false; this.kit.add(q); });
  }
  readonly kit = new T.Group();
  private target(w: number, h: number, depth = false) { return new T.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type: T.HalfFloatType, depthBuffer: depth, samples: depth ? this.samples : 0, minFilter: T.LinearFilter, magFilter: T.LinearFilter, generateMipmaps: false }); }
  resize(w: number, h: number) { if (this.main.width === w && this.main.height === h) return; this.main.setSize(w, h); [...this.down, ...this.up].forEach((x) => x.dispose()); this.down = [1, 2, 3, 4, 5].map((i) => this.target(w >> i, h >> i)); this.up = [1, 2, 3, 4].map((i) => this.target(w >> i, h >> i)); }
  private pass(m: T.RawShaderMaterial, to: T.WebGLRenderTarget | null) { this.quad.material = m; this.renderer.setRenderTarget(to); this.renderer.render(this.scene, this.cam); }
  render(scene: T.Scene, cam: T.Camera, t: number) {
    const { renderer: r, mats: m, down, up } = this; r.setRenderTarget(this.main); r.render(scene, cam); let from: T.Texture = this.main.texture, w = this.main.width, h = this.main.height;
    for (const d of down) { m.down.uniforms.a.value = from; m.down.uniforms.px.value.set(0.75 / d.width / 2, 0.75 / d.height / 2); this.pass(m.down, d); from = d.texture; } let low = down[4].texture;
    for (let i = 3; i >= 0; i--) { m.up.uniforms.a.value = down[i].texture; m.up.uniforms.b.value = low; m.up.uniforms.px.value.set(0.5 / up[i].width, 0.5 / up[i].height); m.up.uniforms.k.value = 0.62; this.pass(m.up, up[i]); low = up[i].texture; }
    const u = m.out.uniforms; u.a.value = this.main.texture; u.b1.value = down[0].texture; u.b2.value = down[1].texture; u.glow.value = up[0].texture; u.look.value.set(this.look.blur, this.look.focus, this.look.vignette, this.look.fade); u.size.value.set(w, h); u.t.value = t % 10; this.pass(m.out, null);
  }
  dispose() { [this.main, ...this.down, ...this.up].forEach((x) => x.dispose()); Object.values(this.mats).forEach((x) => x.dispose()); this.quad.geometry.dispose(); }
}
