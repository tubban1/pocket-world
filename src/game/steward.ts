import { FORMS_OF, idea, listen } from '../world/dream.ts';
import { ELEMENT, type Element } from '../world/elements.ts';
import { TRAITS } from '../world/genome.ts';
import { pick, rolls } from '../world/random.ts';
import { awake } from '../world/state.ts';
import { nextActions, type Next } from './view.ts';
import type { World } from './store.ts';

const WISHES = ['wings', 'glowing veins', 'a longer tail', 'many eyes', 'a shell of glass', 'floating', 'a singing throat', 'frost along its back', 'flowers', 'a crown of light'];
/**
 * The free rules, playing on someone's behalf: answer the sky first, then grow what is weak, then make something new.
 * The owner's goal is read for looks and leanings. It needs no model and costs nothing.
 */
export function steward(w: World, now: number): Next | null {
  const { p } = w, acts = nextActions(w, 'en', now).filter((x) => ['create_life', 'evolve_entity', 'discover_resources'].includes(x.tool)); if (!acts.length) return null;
  const roll = rolls(p.seed, p.draws, 'steward'), hints = listen(p.goal), alive = awake(p).length, open = p.events.some((e) => e.status === 'open'), by = (t: string) => acts.filter((x) => x.tool === t);
  const answer = open && acts[0], make = by('create_life').find((x) => x !== answer) ?? by('create_life')[0], grow = by('evolve_entity')[0], seek = by('discover_resources')[0], calm = alive >= 14;
  // A young planet gathers and creates; a settled one mostly grows what it has.
  const choice = answer && roll('answer') < 0.9 ? answer : grow && alive >= 3 && roll('grow') < (calm ? 0.9 : 0.35) ? grow : make && !calm ? make : seek && (alive < 3 || p.units.length < 3) ? seek : grow ?? seek ?? make; if (!choice) return null;
  const a = { ...choice.arguments };
  if (choice.tool === 'evolve_entity') a.desired_trait = hints.traits.length && roll('hint') < 0.7 ? pick(roll('t'), hints.traits).replace('_', ' ') : pick(roll('w'), WISHES);
  if (choice.tool === 'create_life') {
    const els = (a.resource_ids as string[]).map((id) => p.units.find((u) => u.id === id)!.element), third = p.units.find((u) => !(a.resource_ids as string[]).includes(u.id)); if (third && p.units.length >= 4 && roll('third') < 0.45) a.resource_ids = [...(a.resource_ids as string[]), third.id];
    const form = hints.forms.length && roll('form') < 0.5 ? pick(roll('f'), hints.forms) : (idea(els, p.look + p.draws).form ?? pick(roll('g'), FORMS_OF[els[0]]));
    // No concept: the engine then writes its own true sentence in both languages.
    a.concept = ''; a.traits = hints.traits.length ? hints.traits.slice(0, 2) : roll('tr') < 0.6 ? [pick(roll('trait'), TRAITS)] : []; a.design = { form, ...(a.design as object ?? {}) };
  }
  return { ...choice, arguments: a };
}
/** House planets say yes to fair offers. They are labelled as house planets everywhere. */
export const fair = (offered: unknown[], requested: unknown[]) => offered.length >= requested.length && offered.length > 0;
export const essenceName = (e: Element) => ELEMENT[e].name.en;
