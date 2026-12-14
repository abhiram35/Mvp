import { isMissingFunction, loadPage, parseCursorPage, resetPagingFallback, usesOffsetFallback, type PagedSource } from '../paging';

const notFound = { code: 'PGRST202', message: 'Could not find the function public.get_clip_feed_page in the schema cache' };

function source(over: Partial<PagedSource<string>> = {}): PagedSource<string> {
  return {
    name: 'test_page',
    pageSize: 2,
    cursor: jest.fn(async () => ({ items: ['a', 'b'], next_cursor: { after: 'b' } })),
    offset: jest.fn(async (o: number) => ['x', 'y'].slice(0, o === 0 ? 2 : 1)),
    mapItems: (rows) => rows as string[],
    ...over,
  };
}

beforeEach(() => resetPagingFallback());

describe('isMissingFunction', () => {
  it('matches PGRST202 and the PostgREST message, nothing else', () => {
    expect(isMissingFunction(notFound)).toBe(true);
    expect(isMissingFunction({ message: 'Could not find the function public.x(p_a) in the schema cache' })).toBe(true);
    expect(isMissingFunction({ code: '42501', message: 'permission denied' })).toBe(false);
    expect(isMissingFunction(null)).toBe(false);
    expect(isMissingFunction('PGRST202')).toBe(false);
  });
});

describe('parseCursorPage', () => {
  it('reads an object, a JSON string, a one-element array and a wrapped column', () => {
    const body = { items: [{ id: 1 }], next_cursor: { s: 1 } };
    for (const data of [body, JSON.stringify(body), [body], { get_clip_feed_page: body }]) {
      expect(parseCursorPage(data)).toEqual({ items: [{ id: 1 }], nextCursor: { s: 1 } });
    }
  });

  it('treats null / empty cursors as the last page and junk as empty', () => {
    expect(parseCursorPage({ items: [1], next_cursor: null }).nextCursor).toBeNull();
    expect(parseCursorPage({ items: [1] }).nextCursor).toBeNull();
    expect(parseCursorPage({ items: [1], next_cursor: {} }).nextCursor).toBeNull();
    expect(parseCursorPage(null)).toEqual({ items: [], nextCursor: null });
    expect(parseCursorPage('nope')).toEqual({ items: [], nextCursor: null });
    expect(parseCursorPage({ items: 'x' }).items).toEqual([]);
  });
});

describe('loadPage', () => {
  it('first page: calls the cursor RPC with a null cursor and returns the next cursor', async () => {
    const src = source();
    const page = await loadPage(src, null);
    expect(src.cursor).toHaveBeenCalledWith(null);
    expect(page).toEqual({ items: ['a', 'b'], next: { mode: 'cursor', cursor: { after: 'b' } } });
  });

  it('later pages pass the stored cursor; a missing next_cursor ends the feed', async () => {
    const cursor = jest.fn(async () => ({ items: ['c'], next_cursor: null }));
    const page = await loadPage(source({ cursor }), { mode: 'cursor', cursor: { after: 'b' } });
    expect(cursor).toHaveBeenCalledWith({ after: 'b' });
    expect(page).toEqual({ items: ['c'], next: null });
  });

  it('a full cursor page is not the end just because it is short after normalising', async () => {
    const cursor = jest.fn(async () => ({ items: ['a', 'bad'], next_cursor: 'k' }));
    const page = await loadPage(source({ cursor, mapItems: (rows) => rows.filter((r) => r !== 'bad') as string[] }), null);
    expect(page.items).toEqual(['a']);
    expect(page.next).toEqual({ mode: 'cursor', cursor: 'k' });
  });

  it('falls back to offset paging on PGRST202 and remembers it', async () => {
    const cursor = jest.fn(async () => {
      throw notFound;
    });
    const src = source({ cursor });
    const first = await loadPage(src, null);
    expect(first).toEqual({ items: ['x', 'y'], next: { mode: 'offset', offset: 2 } });
    expect(usesOffsetFallback('test_page')).toBe(true);

    const second = await loadPage(src, first.next);
    expect(src.offset).toHaveBeenLastCalledWith(2);
    expect(second).toEqual({ items: ['x'], next: null }); // short page = end

    // A pull-to-refresh does not probe the missing RPC again.
    await loadPage(src, null);
    expect(cursor).toHaveBeenCalledTimes(1);
  });

  it('rethrows other errors and does not switch to offset', async () => {
    const boom = { code: '42501', message: 'permission denied' };
    const src = source({
      cursor: jest.fn(async () => {
        throw boom;
      }),
    });
    await expect(loadPage(src, null)).rejects.toBe(boom);
    expect(src.offset).not.toHaveBeenCalled();
    expect(usesOffsetFallback('test_page')).toBe(false);
  });

  it('rethrows a missing function on a later cursor page instead of mixing modes', async () => {
    const src = source({
      cursor: jest.fn(async () => {
        throw notFound;
      }),
    });
    await expect(loadPage(src, { mode: 'cursor', cursor: 1 })).rejects.toBe(notFound);
  });
});
