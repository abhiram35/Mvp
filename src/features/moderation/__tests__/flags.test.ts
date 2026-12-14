import { listContentFlags, normaliseContentFlag, resolveContentFlag } from '../api';

const mockRpc = jest.fn();
jest.mock('../../../lib/supabase', () => ({
  supabase: { rpc: (...a: unknown[]) => mockRpc(...a) },
  errorMessage: (e: unknown) => String((e as { message?: string })?.message ?? 'Something went wrong. Please try again.'),
}));

const flag = {
  id: 'f1',
  profile_id: 'u1',
  username: 'rhea',
  display_name: 'Rhea',
  source: 'chat_message',
  category: 'slur',
  excerpt: 'you are ***',
  status: 'open',
  created_at: '2026-12-01T10:00:00Z',
  flags_total: 5,
  flags_30d: '2',
};

beforeEach(() => mockRpc.mockReset());

describe('normaliseContentFlag', () => {
  it('reads an object or a JSON string and coerces counts', () => {
    const expected = { ...flag, flags_30d: 2 };
    expect(normaliseContentFlag(flag)).toEqual(expected);
    expect(normaliseContentFlag(JSON.stringify(flag))).toEqual(expected);
  });

  it('fills safe defaults and drops rows without ids', () => {
    const f = normaliseContentFlag({ id: 'f2', profile_id: 'u2', username: 'kai' });
    expect(f).toMatchObject({ display_name: 'kai', excerpt: '', status: 'open', flags_total: 0, flags_30d: 0 });
    expect(normaliseContentFlag({ id: 'f3' })).toBeNull();
    expect(normaliseContentFlag('not json')).toBeNull();
    expect(normaliseContentFlag(null)).toBeNull();
    expect(normaliseContentFlag([flag])).toBeNull();
  });
});

describe('moderator flag RPCs', () => {
  it('lists with status / limit / offset and skips unusable rows', async () => {
    mockRpc.mockResolvedValueOnce({ data: [flag, { nope: true }], error: null });
    const rows = await listContentFlags('open', 20, 20);
    expect(mockRpc).toHaveBeenCalledWith('list_content_flags', { p_status: 'open', p_limit: 20, p_offset: 20 });
    expect(rows.map((r) => r.id)).toEqual(['f1']);
  });

  it('resolves with the flag id and action', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: null });
    await resolveContentFlag('f1', 'ban_7d');
    expect(mockRpc).toHaveBeenCalledWith('resolve_content_flag', { p_flag_id: 'f1', p_action: 'ban_7d' });
  });

  it('shows "only moderators" for a permission error', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'permission denied' } });
    await expect(resolveContentFlag('f1', 'warn')).rejects.toThrow('Only moderators can do this.');
  });
});
