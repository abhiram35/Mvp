import {
  canIdentifyForTelemetry,
  createAgeAwareFetch,
  registerAgeRefresh,
  setAgeStatus,
  telemetryAllowed,
  UNKNOWN_AGE,
  type AgeStatus,
} from '../ageGate';

const REST = 'https://x.supabase.co/rest/v1';
const teen: AgeStatus = { band: 'teen', source: 'server' };
const adult: AgeStatus = { band: 'adult', source: 'server' };

beforeEach(() => setAgeStatus(null, UNKNOWN_AGE));

describe('age step refusals', () => {
  it('re-reads the status on age_required and leaves the response readable', async () => {
    const refresh = jest.fn();
    registerAgeRefresh(refresh);
    const base = jest.fn(async () => new Response('{"message":"age_required"}', { status: 400 }));
    const res = await createAgeAwareFetch(base)(`${REST}/rpc/post_clip`, { method: 'POST' });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(await res.json()).toEqual({ message: 'age_required' });
  });

  it('sends a teen’s writes like anyone’s', async () => {
    setAgeStatus('u', teen);
    const base = jest.fn(async () => new Response('{}', { status: 201 }));
    await createAgeAwareFetch(base)(`${REST}/messages`, { method: 'POST' });
    expect(base).toHaveBeenCalledTimes(1);
  });
});

describe('telemetry', () => {
  it('identifies adults only', () => {
    setAgeStatus('u', adult);
    expect(canIdentifyForTelemetry('u')).toBe(true);
    expect(canIdentifyForTelemetry('other')).toBe(false);
    setAgeStatus('u', teen);
    expect(canIdentifyForTelemetry('u')).toBe(false);
    setAgeStatus('u', UNKNOWN_AGE);
    expect(canIdentifyForTelemetry('u')).toBe(false);
  });

  it('waits for the status to load before deciding', async () => {
    const allowed = telemetryAllowed('u');
    setAgeStatus('u', adult);
    await expect(allowed).resolves.toBe(true);
  });
});
