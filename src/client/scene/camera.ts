import * as T from 'three';
import { R } from '../../render/land.ts';

/** A shot is always the same few numbers, so any view can glide into any other without passing through the planet. */
export interface Shot { /** Ground point being looked at. */ n: T.Vector3; /** Compass heading, height angle above the ground, distance, and how high above the ground to aim. */ az: number; el: number; d: number; h: number; /** Slide to the right of the ground point, for bodies that are longer on one side. */ x?: number }
const wrap = (a: number) => ((((a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI, ease = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
export class Rig {
  readonly cam = new T.PerspectiveCamera(32, 1, 0.12, 400); readonly target = new T.Vector3(); readonly up = new T.Vector3(0, 1, 0); shot: Shot = { n: new T.Vector3(0, 0, 1), az: 0, el: 1.1, d: 60, h: -6 }; private from: Shot | null = null; private to: Shot | null = null; private k = 1; private dur = 1; private vn = new T.Vector2(); private north = new T.Vector3(0, 1, 0); shake = 0; drift = 0.02; private idle = 0; inset = { x: 0, y: 0 }; floor: (d: T.Vector3) => number = () => 0;
  get moving() { return this.k < 1; }
  /** Local axes at a ground point. North is carried along instead of recomputed, so nothing spins at the poles. */
  axes(n: T.Vector3) { const e = new T.Vector3().crossVectors(this.north, n); if (e.lengthSq() < 1e-4) e.set(1, 0, 0); e.normalize(); return { e, f: new T.Vector3().crossVectors(n, e).normalize() }; }
  go(to: Shot, seconds: number) { const s = this.shot; this.vn.set(0, 0); if (seconds <= 0) { this.shot = { ...to, n: to.n.clone().normalize() }; this.k = 1; this.to = null; return; } this.from = { ...s, n: s.n.clone() }; this.to = { ...to, n: to.n.clone().normalize(), az: s.az + wrap(to.az - s.az) }; this.k = 0; this.dur = seconds; }
  drag(dx: number, dy: number, wide: number) { this.k = 1; this.idle = 0; const s = this.shot; if (wide > 0.5) { const { e, f } = this.axes(s.n), c = Math.cos(s.az), q = Math.sin(s.az), rx = e.clone().multiplyScalar(c).addScaledVector(f, -q), ry = f.clone().multiplyScalar(c).addScaledVector(e, q); s.n.addScaledVector(rx, -dx).addScaledVector(ry, dy).normalize(); this.vn.set(dx, dy); } else { s.az -= dx * 1.5; s.el = Math.min(1.3, Math.max(0.03, s.el + dy * 1.1)); this.vn.set(0, 0); } }
  zoom(f: number, near = 2.2, far = 62) { this.k = 1; this.idle = 0; const s = this.shot, d = Math.min(far, Math.max(near, s.d * f)); s.d = d; }
  /** 0 beside a creature, 1 when the whole planet is in view. */
  get wide() { return Math.min(1, Math.max(0, (this.shot.d - 9) / 14)); }
  tick(dt: number, t: number, still: boolean) {
    const s = this.shot; if (this.k < 1 && this.from && this.to) { this.k = Math.min(1, this.k + dt / this.dur); const e = ease(this.k), a = this.from, b = this.to, dot = Math.min(1, Math.max(-1, a.n.dot(b.n))), th = Math.acos(dot); if (th > 1e-3 && th < 3.1) s.n.copy(a.n).multiplyScalar(Math.sin((1 - e) * th) / Math.sin(th)).addScaledVector(b.n, Math.sin(e * th) / Math.sin(th)).normalize(); else if (th >= 3.1) s.n.copy(a.n).lerp(b.n, e).add(new T.Vector3(0, Math.sin(e * Math.PI) * 0.5, 0)).normalize(); else s.n.copy(b.n); s.az = a.az + (b.az - a.az) * e; /* Coming down it stays high until it is close, and leaving it climbs first, so it never grazes the hills. */ const far = Math.log(b.d / a.d), up = far < -0.9 ? e ** 2.2 : far > 0.9 ? 1 - (1 - e) ** 2.2 : e; s.el = a.el + (b.el - a.el) * up; /* and it keeps its eye on whoever it is leaving or coming to. */ s.h = a.h + (b.h - a.h) * (far < -0.9 ? 1 - (1 - e) ** 3 : far > 0.9 ? e ** 3 : e);  s.x = (a.x ?? 0) + ((b.x ?? 0) - (a.x ?? 0)) * e; const arc = 1 + Math.sin(e * Math.PI) * Math.min(0.9, th * 0.7); s.d = Math.exp(Math.log(a.d) + (Math.log(b.d) - Math.log(a.d)) * e) * arc; }
    else if (!still) { this.idle += dt; const v = this.vn; if (v.lengthSq() > 1e-8) { const { e, f } = this.axes(s.n); s.n.addScaledVector(e, -v.x * 0.6).addScaledVector(f, v.y * 0.6).normalize(); v.multiplyScalar(Math.exp(-dt * 3.4)); } s.az += this.drift * dt * Math.min(1, this.idle / 2); }
    this.place(t, still);
  }
  place(t: number, still: boolean) {
    const s = this.shot, { e, f } = this.axes(s.n), g = this.floor(s.n), side = f.clone().multiplyScalar(-Math.cos(s.az)).addScaledVector(e, Math.sin(s.az)); this.target.copy(s.n).multiplyScalar(R + g + s.h); if (s.x) this.target.addScaledVector(new T.Vector3().crossVectors(s.n, side), s.x); const pos = this.target.clone().addScaledVector(side, Math.cos(s.el) * s.d).addScaledVector(s.n, Math.sin(s.el) * s.d);
    const pn = pos.clone().normalize(), low = R + Math.max(0, this.floor(pn)) + 0.32, len = pos.length(); if (len < low) pos.copy(pn).multiplyScalar(low); if (!still) { const k = Math.min(0.05, s.d * 0.0035); pos.addScaledVector(e, Math.sin(t * 0.43) * k).addScaledVector(s.n, Math.sin(t * 0.57 + 1) * k * 0.7); if (this.shake > 0) pos.add(new T.Vector3(Math.sin(t * 31), Math.sin(t * 37 + 1), Math.sin(t * 41 + 2)).multiplyScalar(0.02 * this.shake)); }
    this.up.copy(s.n); this.cam.position.copy(pos); this.cam.up.copy(this.up); this.cam.lookAt(this.target); this.cam.updateMatrixWorld();
  }
  frame(w: number, h: number) { const a = w / h; this.cam.aspect = a; this.cam.fov = a >= 1 ? 32 : Math.min(58, (Math.atan(Math.tan((32 * Math.PI) / 360) / Math.max(0.42, a) * 0.92) * 360) / Math.PI); this.cam.setViewOffset(w, h, Math.round(this.inset.x * w), Math.round(this.inset.y * h), w, h); this.cam.updateProjectionMatrix(); }
}
