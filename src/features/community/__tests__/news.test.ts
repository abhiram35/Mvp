import * as WebBrowser from 'expo-web-browser';
import { Linking } from 'react-native';
import { openNewsLink, readOnLabel } from '../News';

jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));

describe('Vinq News helpers', () => {
  beforeEach(() => jest.clearAllMocks());

  it('names the source in the link label', () => {
    expect(readOnLabel('Steam')).toBe('Read on Steam');
    expect(readOnLabel('  ')).toBe('Read the full story');
    expect(readOnLabel(null)).toBe('Read the full story');
  });

  it('opens only https links, in the in-app browser', async () => {
    (WebBrowser.openBrowserAsync as jest.Mock).mockResolvedValue({ type: 'opened' });
    await expect(openNewsLink('https://www.invenglobal.com/articles/1')).resolves.toBe(true);
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith('https://www.invenglobal.com/articles/1', expect.any(Object));
    await expect(openNewsLink('javascript:alert(1)')).resolves.toBe(false);
    await expect(openNewsLink('http://example.com')).resolves.toBe(false);
    await expect(openNewsLink(null)).resolves.toBe(false);
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledTimes(1);
  });

  it('falls back to the system browser when the in-app one fails', async () => {
    (WebBrowser.openBrowserAsync as jest.Mock).mockRejectedValue(new Error('no browser'));
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await expect(openNewsLink('https://example.com/story')).resolves.toBe(true);
    expect(open).toHaveBeenCalledWith('https://example.com/story');
  });
});
