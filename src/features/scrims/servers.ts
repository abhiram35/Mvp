// Game servers for scrims (mirrors gg_game_servers in 0038_scrim_servers.sql).
// VALORANT: Riot's Asia-Pacific servers (support-valorant.riotgames.com "Server Select") plus
// Bahrain for the Middle East. CS2: Valve's India locations and the nearby ones teams host on.
// The hints are for players in India, where Vinq starts.
import type { Region } from '../../lib/types';
import { regionArea } from './logic';

export interface GameServer {
  id: string;
  label: string;
  /** Rough ping from India, as a word (never a number: it depends on the ISP and city). */
  fromIndia: 'best' | 'good' | 'high';
}

const VALORANT: GameServer[] = [
  { id: 'mumbai', label: 'Mumbai', fromIndia: 'best' },
  { id: 'singapore', label: 'Singapore', fromIndia: 'good' },
  { id: 'hong_kong', label: 'Hong Kong', fromIndia: 'high' },
  { id: 'tokyo', label: 'Tokyo', fromIndia: 'high' },
  { id: 'sydney', label: 'Sydney', fromIndia: 'high' },
  { id: 'bahrain', label: 'Bahrain', fromIndia: 'good' },
];

const CS2: GameServer[] = [
  { id: 'mumbai', label: 'Mumbai', fromIndia: 'best' },
  { id: 'chennai', label: 'Chennai', fromIndia: 'best' },
  { id: 'singapore', label: 'Singapore', fromIndia: 'good' },
  { id: 'dubai', label: 'Dubai', fromIndia: 'good' },
  { id: 'hong_kong', label: 'Hong Kong', fromIndia: 'high' },
  { id: 'tokyo', label: 'Tokyo', fromIndia: 'high' },
  { id: 'sydney', label: 'Sydney', fromIndia: 'high' },
  { id: 'frankfurt', label: 'Frankfurt', fromIndia: 'high' },
];

const BY_GAME: Record<string, GameServer[]> = { valorant: VALORANT, cs2: CS2 };

export function gameServers(gameId: string | null | undefined): GameServer[] {
  return (gameId && BY_GAME[gameId]) || [];
}

const ALL = new Map<string, string>([...VALORANT, ...CS2].map((s) => [s.id, s.label]));

export function serverLabel(id: string | null | undefined): string | null {
  if (!id) return null;
  return ALL.get(id) ?? id.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

const HINT: Record<GameServer['fromIndia'], string> = {
  best: 'Lowest ping from India',
  good: 'Playable from India',
  high: 'High ping from India',
};

/** Dropdown options for a game, with ping hints for players in India. */
export function serverOptions(gameId: string | null | undefined, myRegion?: Region | null): { value: string; label: string; description?: string }[] {
  const india = !myRegion || regionArea(myRegion) === 'india';
  return gameServers(gameId).map((s) => ({ value: s.id, label: s.label, description: india ? HINT[s.fromIndia] : undefined }));
}

/** Servers a new team starts with, from its area (the captain can change them). */
export function defaultServers(gameId: string, region: Region | null | undefined): string[] {
  const area = regionArea(region);
  const has = (ids: string[]) => ids.filter((id) => gameServers(gameId).some((s) => s.id === id));
  if (area === 'india' || area === 'south_asia') return has(gameId === 'cs2' ? ['mumbai', 'chennai', 'singapore'] : ['mumbai', 'singapore']);
  if (area === 'middle_east') return has(gameId === 'cs2' ? ['dubai', 'mumbai'] : ['bahrain', 'mumbai']);
  if (area === 'southeast_asia') return has(['singapore', 'hong_kong']);
  if (area === 'europe') return has(['frankfurt']);
  return [];
}

/** "Mumbai · Singapore", or null when none are set. */
export function serversLine(ids: readonly string[] | null | undefined): string | null {
  if (!ids || ids.length === 0) return null;
  return ids.map((id) => serverLabel(id)).join(' · ');
}

/** Board filter: does this scrim fit the servers I can play on? Unset servers always fit. */
export function fitsServers(scrimServer: string | null | undefined, mine: ReadonlySet<string>): boolean {
  return !scrimServer || mine.size === 0 || mine.has(scrimServer);
}
