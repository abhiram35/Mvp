// Rank tiers → colours, like the emblems in the games themselves. Pure, for tests.

export interface RankTier {
  /** The tier word as shown ("Diamond"). */
  name: string;
  /** Emblem colour. */
  color: string;
  /** 0 (iron) … 9 (top tier): bigger = stronger glow. */
  power: number;
}

// Matched in order against the rank text (case-insensitive). Top tiers first so "Grandmaster"
// isn't read as "Master" and "Global Elite" isn't read as "Elite".
const TIERS: readonly [RegExp, string, string, number][] = [
  [/\bradiant\b/i, 'Radiant', '#FFE38A', 9],
  [/\bconqueror\b/i, 'Conqueror', '#FF5A5F', 9],
  [/\bchallenger\b/i, 'Challenger', '#7CC4FF', 9],
  [/\bapex predator\b|\bpredator\b/i, 'Predator', '#FF4D4D', 9],
  [/\bglobal elite\b/i, 'Global Elite', '#F5C542', 9],
  [/\bgrand ?master\b/i, 'Grandmaster', '#EF4444', 8],
  [/\bimmortal\b/i, 'Immortal', '#E5484D', 8],
  [/\blegendary\b|\bmythic\b|\bheroic\b/i, '', '#F97316', 7],
  [/\bace\b|\bmaster\b/i, '', '#C084FC', 7],
  [/\bascendant\b/i, 'Ascendant', '#2FBF71', 6],
  [/\bcrown\b|\bdiamond\b/i, '', '#B57BFF', 6],
  [/\bplatinum\b|\bplat\b/i, 'Platinum', '#3CCFCF', 5],
  [/\bgold\b/i, 'Gold', '#F2B705', 4],
  [/\bsilver\b/i, 'Silver', '#B8C2CC', 3],
  [/\bbronze\b/i, 'Bronze', '#C47A3D', 2],
  [/\biron\b|\bunranked\b/i, '', '#8A8F98', 0],
];

/** The tier of a rank text ("Diamond 2", "VALORANT · Immortal 1"), or null when it isn't one we know. */
export function rankTier(rank: string | null | undefined): RankTier | null {
  const text = (rank ?? '').trim();
  if (!text) return null;
  for (const [re, name, color, power] of TIERS) {
    const m = re.exec(text);
    if (m) return { name: name || m[0].replace(/^\w/, (c) => c.toUpperCase()), color, power };
  }
  return null;
}

/** "VALORANT · Diamond 2" → { game: 'VALORANT', rank: 'Diamond 2' }; a label without a game → rank only. */
export function splitRankLabel(label: string | null | undefined): { game: string | null; rank: string } | null {
  const text = (label ?? '').trim();
  if (!text) return null;
  const at = text.indexOf(' · ');
  return at > 0 ? { game: text.slice(0, at).trim(), rank: text.slice(at + 3).trim() } : { game: null, rank: text };
}
