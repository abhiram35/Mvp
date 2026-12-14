import { resetPagingFallback } from '../../../lib/paging';
import { fetchCommunityPostsPage } from '../posts';

const mockRpc = jest.fn();
jest.mock('../../../lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) }, pausedMessageFor: () => null }));
jest.mock('../../safety/blocks', () => ({ useBlockedIds: () => ({ blockedIds: new Set() }) }));

const row = (id: string) => ({ post: { id, author_id: 'u', kind: 'take', title: 't', body: 'b', created_at: '2026-01-01T00:00:00Z' }, author: { id: 'u', username: 'u' } });
const params = { sort: 'new', kind: null, gameId: null, search: '  mouse  ' } as const;

beforeEach(() => {
  mockRpc.mockReset();
  resetPagingFallback();
});

describe('community feed paging', () => {
  it('uses list_community_posts_page with a trimmed search and the cursor', async () => {
    mockRpc.mockResolvedValueOnce({ data: { items: [row('a')], next_cursor: { k: 'a' } }, error: null });
    const page = await fetchCommunityPostsPage(params, null, 20);
    expect(mockRpc).toHaveBeenCalledWith('list_community_posts_page', { p_sort: 'new', p_kind: null, p_game_id: null, p_search: 'mouse', p_limit: 20, p_cursor: null });
    expect(page.items).toHaveLength(1);
    expect(page.next).toEqual({ mode: 'cursor', cursor: { k: 'a' } });
  });

  it('falls back to list_community_posts (offset) on PGRST202', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'x' } });
    mockRpc.mockResolvedValueOnce({ data: [row('a'), row('b')], error: null });
    const page = await fetchCommunityPostsPage(params, null, 2);
    expect(mockRpc).toHaveBeenLastCalledWith('list_community_posts', { p_sort: 'new', p_kind: null, p_game_id: null, p_search: 'mouse', p_limit: 2, p_offset: 0 });
    expect(page.next).toEqual({ mode: 'offset', offset: 2 });
  });
});
