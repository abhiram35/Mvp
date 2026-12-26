import { isMissingFunction } from '../../lib/paging';
import { supabase } from '../../lib/supabase';
import type { DuoWith, Gender } from '../../lib/types';
import { asDuoWith } from './gender';

/**
 * Saves my gender and duo preference. Resolves false (and changes nothing) when the server
 * doesn't have the function yet, so saving a profile never fails because of it.
 */
export async function setDuoIdentity(gender: Gender | null, duoWith: readonly DuoWith[]): Promise<boolean> {
  const { error } = await supabase.rpc('set_duo_identity', { p_gender: gender, p_duo_with: asDuoWith(duoWith) });
  if (error) {
    if (isMissingFunction(error)) return false;
    throw error;
  }
  return true;
}
