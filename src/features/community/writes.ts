// Community writes: posts, replies, solutions. Counters are server-maintained.
import { supabase } from '../../lib/supabase';
import type { CommunityPost, CommunityPostKind, UUID } from '../../lib/types';
import { removePostImages } from './media';
import { requireUserId } from './shared';

// ── Writes ──────────────────────────────────────────────────────────────────

export interface NewCommunityPost {
  kind: CommunityPostKind;
  game_id: string | null;
  title: string;
  body: string;
  is_spoiler: boolean;
  is_sensitive?: boolean;
  /** Paths already uploaded with uploadPostImages. */
  images?: string[];
  tournament_id?: UUID | null;
}

/** Creates a post and returns its id. */
export async function createPost(input: NewCommunityPost): Promise<UUID> {
  const me = await requireUserId();
  const { data, error } = await supabase
    .from('community_posts')
    .insert({
      author_id: me,
      kind: input.kind,
      game_id: input.game_id,
      title: input.title,
      body: input.body,
      is_spoiler: input.is_spoiler,
      ...(input.is_sensitive ? { is_sensitive: true } : {}),
      ...(input.images && input.images.length > 0 ? { images: input.images } : {}),
      ...(input.tournament_id ? { tournament_id: input.tournament_id } : {}),
    })
    .select('id')
    .single();
  if (error) throw error;
  return (data as { id: UUID }).id;
}

type EditablePost = Pick<CommunityPost, 'title' | 'body' | 'game_id' | 'is_spoiler' | 'is_sensitive'>;

/** Edits a post's title, body, game, spoiler or sensitive flag. The kind can't change. */
export async function updatePost(id: UUID, patch: Partial<EditablePost>): Promise<void> {
  const clean: Partial<EditablePost> = {};
  if (patch.title !== undefined) clean.title = patch.title;
  if (patch.body !== undefined) clean.body = patch.body;
  if (patch.game_id !== undefined) clean.game_id = patch.game_id;
  if (patch.is_spoiler !== undefined) clean.is_spoiler = patch.is_spoiler;
  if (patch.is_sensitive !== undefined) clean.is_sensitive = patch.is_sensitive;
  const { error } = await supabase.from('community_posts').update(clean).eq('id', id);
  if (error) throw error;
}

/** Deletes a post. Its images are removed now when they're mine (the server also queues them). */
export async function deletePost(id: UUID, images: string[] = []): Promise<void> {
  const { error } = await supabase.from('community_posts').delete().eq('id', id);
  if (error) throw error;
  void removePostImages(images);
}

export async function createReply(postId: UUID, body: string): Promise<UUID> {
  const me = await requireUserId();
  const { data, error } = await supabase
    .from('community_replies')
    .insert({ post_id: postId, author_id: me, body })
    .select('id')
    .single();
  if (error) throw error;
  return (data as { id: UUID }).id;
}

/** Deletes a reply (my own, or any reply on my post — enforced by RLS). */
export async function deleteReply(id: UUID): Promise<void> {
  const { error } = await supabase.from('community_replies').delete().eq('id', id);
  if (error) throw error;
}

/** Post author marks a reply on their question as the solution, or clears it with null. */
export async function setSolution(postId: UUID, replyId: UUID | null): Promise<void> {
  const { error } = await supabase.rpc('set_solution', { p_post_id: postId, p_reply_id: replyId });
  if (error) throw error;
}
