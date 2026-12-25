import { useEffect, useRef } from 'preact/hooks';
import { Stage } from '../scene/stage.ts';
import * as S from '../store.ts';
import { t } from '../i18n.ts';
import { still } from './still.ts';

const params = new URLSearchParams(location.search);
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The planet fills the screen and is the main control: drag to turn, pinch or wheel to come closer, tap what you mean. */
export function Planet() {
  const ref = useRef<HTMLCanvasElement>(null), tag = useRef<HTMLDivElement>(null), flat = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!; let s: Stage | null = null;
    try { if (params.has('nogl')) throw new Error('off'); s = new Stage(c, { still: calm() }); } catch { S.plain.value = true; void S.boot(); return; }
    S.setStage(s); (window as any).__stage = s; const fit = () => s.resize(), seen = new ResizeObserver(fit); seen.observe(c);
    const down = new Map<number, { x: number; y: number }>(); let moved = 0, gap = 0, hovered = '';
    const at = (e: PointerEvent) => { const b = c.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; }, spread = () => { const [a, b] = [...down.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    c.onpointerdown = (e) => { c.setPointerCapture(e.pointerId); down.set(e.pointerId, at(e)); if (down.size === 1) moved = 0; if (down.size === 2) { gap = spread(); moved = 99; } S.touch(); };
    c.onpointermove = (e) => {
      const p = at(e), was = down.get(e.pointerId); if (!was) { if (e.pointerType === 'mouse' && !S.film.value) { const h = s.hit(p.x, p.y), id = h.being ?? h.region ?? ''; if (id !== hovered) { hovered = id; name(id); c.style.cursor = id ? 'pointer' : 'grab'; } } return; }
      moved += Math.hypot(p.x - was.x, p.y - was.y); down.set(e.pointerId, p); if (S.film.value) return; if (down.size === 2) { const g = spread(); if (gap > 10) s.zoom(gap / g); gap = g; } else if (moved > 6) { s.drag(p.x - was.x, p.y - was.y); S.touch(); }
    };
    c.onpointerup = c.onpointercancel = (e) => { const p = at(e), tap = down.size === 1 && moved <= 6 && e.type === 'pointerup'; down.delete(e.pointerId); if (!tap || S.film.value || !['home', 'visit', 'arena', 'share'].includes(S.view.value)) return; const h = s.hit(p.x, p.y); if (h.being) S.pickBeing(h.being); else if (h.region && S.view.value !== 'share') { if (S.place.value === h.region) S.letGo(); else S.pickLand(h.region); } else S.letGo(); };
    c.onpointerleave = () => { hovered = ''; name(''); }; const wheel = (e: WheelEvent) => { e.preventDefault(); if (!S.film.value) s.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0022)); S.touch(); }; c.addEventListener('wheel', wheel, { passive: false });
    c.onkeydown = (e) => { const k: Record<string, () => void> = { ArrowLeft: () => s.drag(40, 0), ArrowRight: () => s.drag(-40, 0), ArrowUp: () => s.drag(0, 40), ArrowDown: () => s.drag(0, -40), '+': () => s.zoom(0.85), '=': () => s.zoom(0.85), '-': () => s.zoom(1.18), Escape: S.letGo }; if (k[e.key]) { e.preventDefault(); k[e.key](); S.touch(); } };
    const label = tag.current!; let shownId = ''; const name = (id: string) => { shownId = id; const b = S.being(id), l = S.land(id); label.textContent = b?.name ?? l?.name ?? ''; };
    s.onFrame = () => { const id = shownId || S.place.value || ''; if (id && id !== S.who.value && !S.film.value && !S.born.value && !S.carry.value) { if (!label.textContent) name(id); const w = s.where(id); if (w) { if (!shownId) label.textContent = S.land(id)?.name ?? ''; label.style.transform = `translate(${w.x.toFixed(1)}px, ${(w.y - (S.being(id) ? w.r * 0.6 + 14 : 26)).toFixed(1)}px) translate(-50%, -100%)`; label.classList.add('on'); return; } } label.classList.remove('on'); };
    void S.boot(); return () => { seen.disconnect(); s.dispose(); S.setStage(null); };
  }, []);
  const p = S.planet.value, focus = S.who.value ?? S.born.value?.entity.entity_id ?? null, given = S.gift.value, seen = S.shown.value;
  useEffect(() => { if (!S.plain.value || !flat.current || S.raising.value < 1) return; const src = seen ? { ...seen.planet, entities: [seen.entity] } : given?.from ?? p; if (!src) return; const c = flat.current; c.classList.toggle('stale', c.dataset.of !== (src.world_id ?? '')); let live = true; void still(c, src, { focus: seen ? seen.entity.entity_id : focus, egg: given?.look }).then(() => { if (live) { c.dataset.of = src.world_id ?? ''; c.classList.remove('stale'); } }); return () => { live = false; }; }, [S.plain.value, S.raising.value, p, focus, given, seen]);
  return <div class="space"><canvas ref={ref} class="planet" tabIndex={0} role="application" aria-label={`${p?.name ?? t('brand')} · ${t('drag')}`} hidden={S.plain.value} />{S.plain.value && <canvas ref={flat} class="planet flat" role="img" aria-label={p?.name ?? t('brand')} />}<div class="scrim" /><div ref={tag} class="tag" aria-hidden="true" /></div>;
}
