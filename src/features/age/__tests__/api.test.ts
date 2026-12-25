import AsyncStorage from '@react-native-async-storage/async-storage';
import { approveChild, completeAge, loadAgeStatus } from '../api';

const mockRpc = jest.fn();
jest.mock('../../../lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));

const ok = (data: unknown) => Promise.resolve({ data, error: null });
const fail = (error: unknown) => Promise.resolve({ data: null, error });
const noBand = { age_band: null, consent_status: null };

beforeEach(async () => {
  mockRpc.mockReset();
  await AsyncStorage.clear();
});

describe('age step before the player card exists', () => {
  it('keeps the answer on the phone and stores it once there is a profile', async () => {
    mockRpc.mockReturnValueOnce(ok({ age_band: 'teen', consent_status: 'pending', saved: false }));
    await expect(completeAge('u1', 2010, 3)).resolves.toEqual({ band: 'teen', consent: 'pending', source: 'local' });

    // Still onboarding: the server has nothing, the kept answer wins.
    mockRpc.mockReturnValueOnce(ok(noBand));
    await expect(loadAgeStatus('u1', null)).resolves.toMatchObject({ band: 'teen', source: 'local' });

    // Profile created: the row has no band yet, so the answer is sent again.
    mockRpc.mockReturnValueOnce(ok({ age_band: 'teen', consent_status: 'pending', saved: true }));
    await expect(loadAgeStatus('u1', { id: 'u1', age_band: null })).resolves.toEqual({ band: 'teen', consent: 'pending', source: 'server' });
    expect(mockRpc).toHaveBeenLastCalledWith('complete_age_and_terms', expect.objectContaining({ p_birth_year: 2010, p_birth_month: 3 }));

    // Nothing is left to resend.
    await expect(loadAgeStatus('u1', { id: 'u1', age_band: 'adult' })).resolves.toMatchObject({ band: 'adult' });
    expect(mockRpc).toHaveBeenCalledTimes(3);
  });
});

describe('loadAgeStatus', () => {
  it('asks get_my_consent for teens, so turning 18 takes effect', async () => {
    mockRpc.mockReturnValueOnce(ok({ age_band: 'adult', consent_status: 'not_required' }));
    await expect(loadAgeStatus('u2', { age_band: 'teen', consent_status: 'granted' })).resolves.toMatchObject({ band: 'adult' });
    expect(mockRpc).toHaveBeenCalledWith('get_my_consent');
  });

  it('uses the last answer when offline, and unknown when there is none', async () => {
    mockRpc.mockReturnValueOnce(ok({ age_band: 'teen', consent_status: 'granted' }));
    await loadAgeStatus('u3', null);
    mockRpc.mockReturnValue(fail({ message: 'Network request failed' }));
    await expect(loadAgeStatus('u3', null)).resolves.toEqual({ band: 'teen', consent: 'granted', source: 'cache' });
    await expect(loadAgeStatus('someone-else', null)).resolves.toMatchObject({ band: null, source: 'unknown' });
  });

  it('does not gate a database without the age functions', async () => {
    mockRpc.mockReturnValueOnce(fail({ code: 'PGRST202' }));
    await expect(loadAgeStatus('u4', { id: 'u4' })).resolves.toMatchObject({ source: 'unsupported' });
  });
});

describe('approveChild', () => {
  it('throws the returned error code', async () => {
    mockRpc.mockReturnValueOnce(ok({ ok: false, error: 'invalid_code' }));
    await expect(approveChild('ABCD2345')).rejects.toThrow('invalid_code');
  });
});
