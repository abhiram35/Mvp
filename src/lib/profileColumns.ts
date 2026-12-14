// Which `profiles` columns the app may read.
//
// Other players' profiles are ALWAYS fetched with an explicit column list, never select('*'): the
// table also holds private and moderation fields (e.g. ban state) that must not reach other clients
// (see supabase/migrations/0020). Add a column here only when a screen really renders it AND the
// database lists it as public. The signed-in user's own row comes from the get_my_profile() RPC.

/** Columns of another player's profile that the app renders (the `Profile` type minus nothing private). */
export const PUBLIC_PROFILE_COLUMNS = [
  'id',
  'username',
  'display_name',
  'avatar_url',
  'bio',
  'region',
  'languages',
  'play_style',
  'has_mic',
  'play_times',
  'created_at',
].join(', ');

/** The small identity card shown next to posts, clips, lobbies, chat messages and lists. */
export const PROFILE_CARD_COLUMNS = 'id, username, display_name, avatar_url';
