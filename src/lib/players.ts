// Teens and adults are separate communities (migration 0021), so a player's profile can come back
// null: other age group, age step not done, or a deleted account. Mappers then keep only the id
// (blank username) and screens show a neutral placeholder with no photo and no profile link.
import type { TFunction } from './i18n/core';

type Named = { username?: string | null; display_name?: string | null };

/** Every real account has a username, so a blank one means we couldn't read the profile. */
export function isHiddenPlayer(p: Named | null | undefined): boolean {
  return !p?.username;
}

export function playerName(p: Named | null | undefined, T: TFunction): string {
  if (!p?.username) return T('age.hiddenPlayer');
  return p.display_name || p.username;
}
