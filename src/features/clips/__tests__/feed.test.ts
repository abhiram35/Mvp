import { resetPagingFallback } from '../../../lib/paging';
import { fetchClipFeedPage } from '../api';

const mockRpc = jest.fn();
jest.mock('../../../lib/supabase', () => ({
  supabase: { rpc: (...a: unknown[]) => mockRpc(...a) },
  errorMessage: (e: unknown) => String((e as { message?: string })?.message ?? e),
}));
jest.mock('../../safety/blocks', () => ({ useBlockedIds: () => ({ blockedIds: new Set() }) }));
jest.mock('../../../providers/AuthProvider', () => ({ useUserId: () => 'me' }));

const clip = (id: string) => ({ id, author_id: 'u', url: `https://youtu.be/${id}`, platform: 'youtube', video_id: id, title: 't', created_at: '2026-01-01T00:00:00Z' });

beforeEach(() => {
  mockRpc.mockReset();
  resetPagingFallback();
});

describe('clip feed paging', () => {
  it('uses get_clip_feed_page and its next_cursor', async () => {
    mockRpc.mockResolvedValueOnce({ data: { items: [clip('a'), clip('b')], next_cursor: { k: 1 } }, error: null });
    const page = await fetchClipFeedPage('for_you', null, 'valorant', 2);
    expect(mockRpc).toHaveBeenCalledWith('get_clip_feed_page', { p_feed: 'for_you', p_game_id: 'valorant', p_limit: 2, p_cursor: null });
    expect(page.items.map((c) => c.id)).toEqual(['a', 'b']);
    expect(page.next).toEqual({ mode: 'cursor', cursor: { k: 1 } });

    mockRpc.mockResolvedValueOnce({ data: { items: [clip('c')], next_cursor: null }, error: null });
    const last = await fetchClipFeedPage('for_you', page.next, 'valorant', 2);
    expect(mockRpc).toHaveBeenLastCalledWith('get_clip_feed_page', { p_feed: 'for_you', p_game_id: 'valorant', p_limit: 2, p_cursor: { k: 1 } });
    expect(last.next).toBeNull();
  });

  it('falls back to the offset RPC (with the snapshot) when 0020 is not deployed', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
    mockRpc.mockResolvedValueOnce({ data: [clip('a'), clip('b')], error: null });
    const page = await fetchClipFeedPage('squad', null, null, 2, '2026-01-01T00:00:00Z');
    expect(mockRpc).toHaveBeenLastCalledWith('get_clip_feed', { p_feed: 'squad', p_game_id: null, p_limit: 2, p_offset: 0, p_as_of: '2026-01-01T00:00:00Z' });
    expect(page.next).toEqual({ mode: 'offset', offset: 2 });
  });
});
