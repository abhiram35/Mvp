import type { ReportTarget } from './types';
import { router } from 'expo-router';
import { Alert } from 'react-native';
import { errorMessage, supabase } from './supabase';

/** Opens (creating if needed) the 1-to-1 chat with another player. Any feature may call this. */
/** Opens (or starts) the DM with a player. `replace` swaps out the current screen (e.g. New message). */
export async function openDm(otherId: string, opts: { replace?: boolean } = {}): Promise<void> {
  const { data, error } = await supabase.rpc('get_or_create_dm', { other_id: otherId });
  if (error || !data) {
    Alert.alert("Can't start chat", error ? errorMessage(error) : 'Please try again.');
    return;
  }
  const to = { pathname: '/chat/[id]' as const, params: { id: String(data) } };
  if (opts.replace) router.replace(to);
  else router.push(to);
}

/** Opens the report screen for any profile, message or LFG post. */
export function openReport(type: ReportTarget, id: string): void {
  router.push({ pathname: '/report', params: { type, id } });
}
