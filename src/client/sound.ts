import { signal } from '@preact/signals';
import { ELEMENTS, type Element } from '../world/elements.ts';
/** Off until asked for. Each essence is one note of a pentatonic scale, so whatever is mixed sounds like itself and never sour. */
export const sound = signal((() => { try { return localStorage.getItem('pw_sound') === '1'; } catch { return false; } })());
const NOTES = [262, 294, 349, 392, 440, 523, 587, 698]; let ctx: AudioContext | null = null, room: ConvolverNode | null = null;
function open() { if (ctx) return ctx; ctx = new AudioContext(); const len = ctx.sampleRate * 2.6, b = ctx.createBuffer(2, len, ctx.sampleRate); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2.6; } room = ctx.createConvolver(); room.buffer = b; const wet = ctx.createGain(); wet.gain.value = 0.5; room.connect(wet).connect(ctx.destination); return ctx; }
export function setSound(on: boolean) { sound.value = on; try { localStorage.setItem('pw_sound', on ? '1' : '0'); } catch { /* fine without it */ } if (on) chime(['tide', 'moon'], 0.5); }
export function chime(els: Element[], weight = 0.8) {
  if (!sound.value) return; try {
    const c = open(); void c.resume(); const now = c.currentTime + 0.02, notes = els.flatMap((e, i) => { const f = NOTES[ELEMENTS.indexOf(e)]; return [[f, i * 0.16], [f * 1.5, 0.5 + i * 0.2], ...(weight > 0.9 ? [[f * 2, 2.2 + i * 0.12], [f * 3, 2.5 + i * 0.1], [f / 2, 2.15]] : [])]; });
    for (const [f, at] of notes) { const o = c.createOscillator(), h = c.createOscillator(), g = c.createGain(), k = c.createGain(); o.type = 'sine'; h.type = 'triangle'; o.frequency.value = f; h.frequency.value = f * 2.003; k.gain.value = 0.16; const s = now + at; g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.13 * weight, s + 0.03); g.gain.exponentialRampToValueAtTime(0.0004, s + 2.2); o.connect(g); h.connect(k).connect(g); g.connect(c.destination); g.connect(room!); o.start(s); h.start(s); o.stop(s + 2.3); h.stop(s + 2.3); }
  } catch { /* a silent planet is still a planet */ }
}
