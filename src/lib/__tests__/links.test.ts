import { Linking } from 'react-native';
import { DISCORD_INVITE_URL, isDiscordInvite, isSafeExternalUrl, parseInternalRoute, safeOpenUrl } from '../links';

describe('Discord invite link', () => {
  it('ships a valid default invite', () => {
    expect(isDiscordInvite(DISCORD_INVITE_URL)).toBe(true);
  });
  it('accepts discord.gg and discord.com/invite links', () => {
    expect(isDiscordInvite('https://discord.gg/sQa6fnPhw')).toBe(true);
    expect(isDiscordInvite('https://discord.com/invite/vinq')).toBe(true);
  });
  it('rejects anything that is not a Discord invite', () => {
    expect(isDiscordInvite('http://discord.gg/abc')).toBe(false);
    expect(isDiscordInvite('https://discord.gg.evil.com/abc')).toBe(false);
    expect(isDiscordInvite('https://evil.com/discord.gg/abc')).toBe(false);
    expect(isDiscordInvite('javascript:alert(1)')).toBe(false);
  });
});

describe('isSafeExternalUrl / safeOpenUrl', () => {
  it('accepts only plain https URLs', () => {
    expect(isSafeExternalUrl('https://www.twitch.tv/vinq')).toBe(true);
    for (const bad of [
      'http://twitch.tv/x',
      'javascript:alert(1)',
      'data:text/html,hi',
      'file:///etc/passwd',
      'intent://scan#Intent;end',
      'vinq://clips/1',
      'https://trusted.com@evil.com/',
      'https://evil.com\\@trusted.com',
      'https://exa mple.com',
      'https://localhost/',
      'https://',
      '//evil.com',
      42,
      null,
    ]) {
      expect(isSafeExternalUrl(bad)).toBe(false);
    }
  });

  it('can restrict hosts to a suffix list', () => {
    expect(isSafeExternalUrl('https://steamcommunity.com/id/x', ['steamcommunity.com'])).toBe(true);
    expect(isSafeExternalUrl('https://www.steamcommunity.com/id/x', ['steamcommunity.com'])).toBe(true);
    expect(isSafeExternalUrl('https://evilsteamcommunity.com/', ['steamcommunity.com'])).toBe(false);
    expect(isSafeExternalUrl('https://steamcommunity.com.evil.io/', ['steamcommunity.com'])).toBe(false);
  });

  it('safeOpenUrl opens https, refuses everything else and never throws', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    expect(await safeOpenUrl('https://discord.gg/abc')).toBe(true);
    expect(open).toHaveBeenCalledWith('https://discord.gg/abc');
    open.mockClear();
    expect(await safeOpenUrl('javascript:alert(1)')).toBe(false);
    expect(open).not.toHaveBeenCalled();
    open.mockRejectedValueOnce(new Error('no handler'));
    expect(await safeOpenUrl('https://example.com')).toBe(false);
  });

  it('parseInternalRoute only allows known in-app routes', () => {
    expect(parseInternalRoute('/clips/3f2a-b1')).toBe('/clips/3f2a-b1');
    expect(parseInternalRoute('vinq://lfg/abc?tab=open')).toBe('/lfg/abc?tab=open');
    expect(parseInternalRoute('/friends/')).toBe('/friends');
    expect(parseInternalRoute('vinq://')).toBe('/');
    expect(parseInternalRoute('/settings/notifications')).toBe('/settings/notifications');
    // The OAuth callback is not a navigable deep link: it is only handled by features/auth/oauth.
    expect(parseInternalRoute('vinq://auth/callback?code=abcdefgh1234')).toBeNull();
    expect(parseInternalRoute('/auth/callback')).toBeNull();
    for (const bad of [
      'https://evil.com',
      'javascript:alert(1)',
      '//evil.com/clips/1',
      '/clips/../moderation/x',
      '/clips/%2e%2e',
      '/unknown',
      '/onboarding',
      '/sign-in',
      '/clips/a/b',
      '/clips/x?next=https://evil.com',
      '/clips/x?tab=<script>',
      'exp://10.0.0.2:8081/--/friends',
      'gg://friends',
      '\\\\evil',
      '',
      7,
    ]) {
      expect(parseInternalRoute(bad)).toBeNull();
    }
  });
});
