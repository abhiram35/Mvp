import { markPlayNowMissing, MISSING_RETRY_MS, playNowKnownMissing, resetPlayNowMissing } from '../api';

describe('Play now missing on the server', () => {
  afterEach(() => resetPlayNowMissing());
  it('is unknown until a "function not found" answer', () => {
    expect(playNowKnownMissing(1_000)).toBe(false);
  });
  it('skips asking again for 10 minutes, then retries', () => {
    markPlayNowMissing(1_000);
    expect(playNowKnownMissing(1_000 + 60_000)).toBe(true);
    expect(playNowKnownMissing(1_000 + MISSING_RETRY_MS + 1)).toBe(false);
  });
});
