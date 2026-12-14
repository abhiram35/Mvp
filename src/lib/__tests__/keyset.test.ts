import { compareNewestFirst, olderThanFilter } from '../paging';

describe('keyset paging helpers', () => {
  it('builds an "older than" filter that also covers rows with the same timestamp', () => {
    expect(olderThanFilter({ created_at: '2026-12-14T13:08:22.123456+00:00', id: '0f8f2c1e-1111-4a2b-9c3d-123456789abc' })).toBe(
      'created_at.lt."2026-12-14T13:08:22.123456+00:00",and(created_at.eq."2026-12-14T13:08:22.123456+00:00",id.lt.0f8f2c1e-1111-4a2b-9c3d-123456789abc)',
    );
  });
  it('refuses keys that could inject into the filter', () => {
    expect(olderThanFilter({ created_at: '2026-01-01),or(id.gt.0', id: 'x' })).toBeNull();
    expect(olderThanFilter({ created_at: '2026-01-01T00:00:00Z', id: 'a,b' })).toBeNull();
  });
  it('orders newest first, then by id for equal timestamps', () => {
    const rows = [
      { created_at: '2026-01-01T00:00:00Z', id: 'a' },
      { created_at: '2026-01-02T00:00:00Z', id: 'b' },
      { created_at: '2026-01-01T00:00:00Z', id: 'c' },
    ];
    expect(rows.sort(compareNewestFirst).map((r) => r.id)).toEqual(['b', 'c', 'a']);
  });
});
