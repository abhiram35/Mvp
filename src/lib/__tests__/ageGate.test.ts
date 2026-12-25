import {
  canIdentifyForTelemetry,
  consentSheet,
  createAgeAwareFetch,
  ensureConsent,
  isSocialWrite,
  registerAgeRefresh,
  setAgeStatus,
  telemetryAllowed,
  UNKNOWN_AGE,
  type AgeStatus,
} from '../ageGate';

const REST = 'https://x.supabase.co/rest/v1';
const pending: AgeStatus = { band: 'teen', consent: 'pending', source: 'server' };
const adult: AgeStatus = { band: 'adult', consent: 'not_required', source: 'server' };

beforeEach(() => {
  setAgeStatus(null, UNKNOWN_AGE);
  consentSheet.set(false);
});

describe('consent gate', () => {
  it('opens the sheet only for a teen without approval', () => {
    setAgeStatus('u', adult);
    expect(ensureConsent()).toBe(true);
    setAgeStatus('u', { ...pending, consent: 'revoked' });
    expect(ensureConsent()).toBe(false);
    expect(consentSheet.get()).toBe(true);
    setAgeStatus('u', { ...pending, consent: 'granted' });
    expect(consentSheet.get()).toBe(false); // approval closes it
    expect(ensureConsent()).toBe(true);
  });

  it('classifies social writes, leaving reads, exits and safety actions alone', () => {
    expect(isSocialWrite(`${REST}/messages`, 'POST')).toBe(true);
    expect(isSocialWrite(`${REST}/messages?select=*`, 'GET')).toBe(false);
    expect(isSocialWrite(`${REST}/friendships?id=eq.1`, 'PATCH')).toBe(true);
    expect(isSocialWrite(`${REST}/friendships?id=eq.1`, 'DELETE')).toBe(false);
    expect(isSocialWrite(`${REST}/lfg_posts?id=eq.1`, 'PATCH')).toBe(false); // closing a lobby
    expect(isSocialWrite(`${REST}/reports`, 'POST')).toBe(false);
    expect(isSocialWrite(`${REST}/blocks`, 'POST')).toBe(false);
    expect(isSocialWrite(`${REST}/profiles`, 'POST')).toBe(false); // onboarding
    expect(isSocialWrite(`${REST}/rpc/toggle_clip_gg`, 'POST')).toBe(true);
    expect(isSocialWrite(`${REST}/rpc/get_my_consent`, 'POST')).toBe(false);
    expect(isSocialWrite(`${REST}/rpc/create_parent_link_code`, 'POST')).toBe(false);
    expect(isSocialWrite(`${REST}/rpc/respond_party_invite`, 'POST', '{"p_accept": true}')).toBe(true);
    expect(isSocialWrite(`${REST}/rpc/respond_party_invite`, 'POST', '{"p_accept":false}')).toBe(false);
  });

  it('refuses a blocked teen’s social write without sending it', async () => {
    const base = jest.fn();
    setAgeStatus('u', pending);
    const res = await createAgeAwareFetch(base)(`${REST}/messages`, { method: 'POST' });
    expect(base).not.toHaveBeenCalled();
    expect(await res.json()).toMatchObject({ message: 'consent_required' });
    expect(consentSheet.get()).toBe(true);
  });

  it('reacts to server refusals and leaves the response readable', async () => {
    const refresh = jest.fn();
    registerAgeRefresh(refresh);
    setAgeStatus('u', adult);
    const base = jest.fn(async () => new Response('{"message":"age_required"}', { status: 400 }));
    const res = await createAgeAwareFetch(base)(`${REST}/rpc/post_clip`, { method: 'POST' });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(await res.json()).toEqual({ message: 'age_required' });
    expect(consentSheet.get()).toBe(false);
  });
});

describe('telemetry', () => {
  it('identifies adults only', () => {
    setAgeStatus('u', adult);
    expect(canIdentifyForTelemetry('u')).toBe(true);
    expect(canIdentifyForTelemetry('other')).toBe(false);
    setAgeStatus('u', { ...pending, consent: 'granted' });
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
