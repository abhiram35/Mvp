import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSafetySnapshot, setSafetyAccount } from '../../../lib/safety';
import { loadSafetyPrefs, saveSafetyPrefs } from '../prefs';

const mockRpc = jest.fn();
jest.mock('../../../lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));
jest.mock('../../../providers/AuthProvider', () => ({ useAuth: () => ({ session: null, age: { band: null } }) }));

const row = { filter_language: false, show_sensitive: false, dm_policy: 'everyone', age_band: 'adult' };
const offline = { data: null, error: { message: 'Network request failed' } };

beforeEach(async () => {
  mockRpc.mockReset();
  await AsyncStorage.clear();
  setSafetyAccount(null, null);
});

it('keeps the cached preferences when offline', async () => {
  setSafetyAccount('u', 'adult');
  mockRpc.mockResolvedValueOnce({ data: row, error: null });
  await expect(loadSafetyPrefs('u')).resolves.toBe(true);

  setSafetyAccount(null, null);
  setSafetyAccount('u', 'adult');
  mockRpc.mockResolvedValueOnce(offline);
  await expect(loadSafetyPrefs('u')).resolves.toBe(false);
  expect(getSafetySnapshot().safety.filterLanguage).toBe(false);
});

it('sends only what changed and adopts the answer', async () => {
  setSafetyAccount('u', 'adult');
  mockRpc.mockResolvedValueOnce({ data: row, error: null });
  await loadSafetyPrefs('u');
  mockRpc.mockResolvedValueOnce({ data: { ...row, dm_policy: 'friends' }, error: null });
  await saveSafetyPrefs({ dmPolicy: 'friends' });
  expect(mockRpc).toHaveBeenLastCalledWith('set_safety_prefs', { p_dm_policy: 'friends' });
  expect(getSafetySnapshot().safety).toMatchObject({ dmPolicy: 'friends', filterLanguage: false });
});

it('takes a change back when it could not be saved', async () => {
  setSafetyAccount('u', 'adult');
  mockRpc.mockResolvedValueOnce({ data: row, error: null });
  await loadSafetyPrefs('u');
  mockRpc.mockResolvedValueOnce(offline);
  await expect(saveSafetyPrefs({ showSensitive: true })).rejects.toMatchObject({ message: 'Network request failed' });
  expect(mockRpc).toHaveBeenLastCalledWith('set_safety_prefs', { p_show_sensitive: true });
  expect(getSafetySnapshot().safety).toMatchObject({ showSensitive: false });
});
