import { picture } from '../../render/picture.ts';
/** Without WebGL the planet is drawn once, by the same software renderer that makes the share cards. */
export async function still(canvas: HTMLCanvasElement, planet: any, o: { focus?: string | null; egg?: any }) {
  const box = canvas.getBoundingClientRect(), scale = Math.min(1, 720 / Math.max(box.width, box.height, 1)), width = Math.max(2, Math.round(box.width * scale)), height = Math.max(2, Math.round(box.height * scale)), tall = height > width;
  await new Promise((r) => setTimeout(r, 30)); // let the words appear first
  const p = await picture({ biome: planet.biome, look: planet.look, climate: planet.climate && (Object.fromEntries(Object.entries(planet.climate).map(([k, v]: [string, any]) => [k, v.now])) as any), regions: planet.regions, lives: (planet.entities ?? []).filter((x: any) => x.genome), focus: o.focus, egg: o.egg }, { width, height, fine: 1, x: tall ? 0.5 : 0.62, y: tall ? 0.4 : 0.48, fill: tall ? 0.36 : 0.55 });
  canvas.width = width; canvas.height = height; canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p.rgba), width, height), 0, 0);
}
