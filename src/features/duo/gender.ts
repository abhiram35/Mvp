// Gender (optional, private) and "who I duo with" (migration 0025). Matching holds both ways on the
// server: two players meet only if each one's gender is in the other's list, or that list is empty.
// Pure helpers (unit-tested); the save call is in genderApi.ts.
import type { DuoWith, Gender } from '../../lib/types';

export const GENDER_OPTIONS: readonly { value: Gender; label: string }[] = [
  { value: 'woman', label: 'Woman' },
  { value: 'man', label: 'Man' },
  { value: 'non_binary', label: 'Non-binary' },
  { value: 'prefer_not', label: 'Prefer not to say' },
];

export const DUO_WITH_OPTIONS: readonly { value: DuoWith; label: string }[] = [
  { value: 'woman', label: 'Women' },
  { value: 'man', label: 'Men' },
  { value: 'non_binary', label: 'Non-binary' },
];

const GENDERS: readonly string[] = GENDER_OPTIONS.map((o) => o.value);
const DUO: readonly string[] = DUO_WITH_OPTIONS.map((o) => o.value);

export function asGender(v: unknown): Gender | null {
  return typeof v === 'string' && GENDERS.includes(v) ? (v as Gender) : null;
}

/** Known values only, no duplicates, in a fixed order. */
export function asDuoWith(v: unknown): DuoWith[] {
  if (!Array.isArray(v)) return [];
  return DUO.filter((g) => v.includes(g)) as DuoWith[];
}

/** Tap on a chip: add or remove it. Picking all three is the same as anyone, so it clears. */
export function toggleDuoWith(current: readonly DuoWith[], g: DuoWith): DuoWith[] {
  const next = current.includes(g) ? current.filter((x) => x !== g) : [...current, g];
  const clean = asDuoWith(next);
  return clean.length === DUO.length ? [] : clean;
}

/** "Anyone", "Women", "Women & non-binary". */
export function duoWithLabel(v: readonly DuoWith[]): string {
  const list = asDuoWith(v);
  if (list.length === 0) return 'Anyone';
  const words = list.map((g) => DUO_WITH_OPTIONS.find((o) => o.value === g)?.label ?? g);
  return words.length === 1 ? words[0]! : `${words.slice(0, -1).join(', ')} & ${words.at(-1)!.toLowerCase()}`;
}

/** True when players who choose who they duo with can't find this player (no gender shared). */
export function hiddenFromChoosers(gender: Gender | null | undefined): boolean {
  return !gender || gender === 'prefer_not';
}
