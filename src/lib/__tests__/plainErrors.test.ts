import { EVENTS_OFF_MESSAGE, GENERIC_MESSAGE, NETWORK_MESSAGE, plainErrorMessage, RATE_LIMITED_MESSAGE } from '../serverErrors';

describe('plainErrorMessage', () => {
  it('turns network failures into one plain line', () => {
    expect(plainErrorMessage(new TypeError('Network request failed'))).toBe(NETWORK_MESSAGE);
    expect(plainErrorMessage({ message: 'TypeError: Failed to fetch' })).toBe(NETWORK_MESSAGE);
    expect(plainErrorMessage({ name: 'AbortError', message: 'Aborted' })).toBe(NETWORK_MESSAGE);
  });

  it('explains storage problems', () => {
    expect(plainErrorMessage({ message: 'Bucket not found', statusCode: '404' })).toMatch(/Uploads aren't switched on/);
    expect(plainErrorMessage({ message: 'The object exceeded the maximum allowed size', statusCode: '413' })).toMatch(/too big/);
    expect(plainErrorMessage({ message: 'mime type image/gif is not supported' })).toMatch(/JPEG, PNG or WebP/);
  });

  it('maps common database codes', () => {
    expect(plainErrorMessage({ code: '23505', message: 'duplicate key value violates unique constraint "x"' })).toBe('That already exists.');
    expect(plainErrorMessage({ code: '23503', message: 'insert or update violates foreign key constraint' })).toMatch(/deleted/);
    expect(plainErrorMessage({ code: '22001', message: 'value too long for type character varying(120)' })).toMatch(/too long/);
    expect(plainErrorMessage({ code: 'PGRST202', message: 'Could not find the function public.x in the schema cache' })).toMatch(/being updated/);
    expect(plainErrorMessage({ code: '57014', message: 'canceling statement due to statement timeout' })).toBe('That took too long. Try again.');
  });

  it('says events are not on yet when the post-type rule refuses one', () => {
    const e = { code: '23514', message: 'new row for relation "community_posts" violates check constraint "community_posts_kind_check"' };
    expect(plainErrorMessage(e)).toBe(EVENTS_OFF_MESSAGE);
    expect(plainErrorMessage({ code: '23514', message: 'violates check constraint "other_check"' })).toMatch(/isn't allowed/);
  });

  it('handles sessions, rate limits and server trouble', () => {
    expect(plainErrorMessage({ message: 'JWT expired', status: 401 })).toMatch(/Sign in again/);
    expect(plainErrorMessage({ message: 'Too Many Requests', status: 429 })).toBe(RATE_LIMITED_MESSAGE);
    expect(plainErrorMessage({ message: 'upstream', status: 503 })).toMatch(/having trouble/);
  });

  it('keeps messages written for players and hides technical ones', () => {
    expect(plainErrorMessage({ code: 'P0001', message: "You can't message this player" })).toBe("You can't message this player");
    expect(plainErrorMessage({ message: 'Invalid login credentials' })).toBe('Invalid login credentials');
    expect(plainErrorMessage({ message: 'column "foo" of relation "bar" does not exist' })).toBe(GENERIC_MESSAGE);
    expect(plainErrorMessage({ message: "Cannot read properties of undefined (reading 'id')" })).toBe(GENERIC_MESSAGE);
    expect(plainErrorMessage({ message: 'x'.repeat(200) })).toBe(GENERIC_MESSAGE);
    expect(plainErrorMessage(null)).toBe(GENERIC_MESSAGE);
    expect(plainErrorMessage('rate_limited')).not.toBe('rate_limited');
  });
});
