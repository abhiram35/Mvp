import { extractDiscordInvite, isOpenableDiscordUrl, stripDiscordInvite, validateDiscordInvite, withDiscordInvite } from '../discord';
import { normaliseParty } from '../logic';

describe('validateDiscordInvite', () => {
  it('accepts discord.gg and discord.com/invite and canonicalises', () => {
    expect(validateDiscordInvite('https://discord.gg/abc123')).toEqual({ ok: true, url: 'https://discord.gg/abc123', code: 'abc123' });
    expect(validateDiscordInvite('  https://discord.com/invite/Val-Squad_1  ')).toEqual({
      ok: true,
      url: 'https://discord.gg/Val-Squad_1',
      code: 'Val-Squad_1',
    });
    expect(validateDiscordInvite('https://discord.gg/abc123/')).toMatchObject({ ok: true, code: 'abc123' });
  });

  it('rejects http, other hosts, lookalikes, extra paths and junk', () => {
    for (const bad of [
      'http://discord.gg/abc123',
      'discord.gg/abc123',
      'https://discord.gg/',
      'https://discord.gg/a',
      'https://discord.gg/abc123/extra',
      'https://discord.gg/abc123?x=1',
      'https://discord.gg.evil.com/abc123',
      'https://evil.com/discord.gg/abc123',
      'https://notdiscord.gg/abc123',
      'https://discord.com/channels/1/2',
      'https://discord.gg/abc 123',
      'javascript:alert(1)',
      'https://user@discord.gg/abc123',
      `https://discord.gg/${'a'.repeat(40)}`,
    ]) {
      expect(validateDiscordInvite(bad).ok).toBe(false);
    }
    expect(validateDiscordInvite('')).toMatchObject({ ok: false });
    expect(validateDiscordInvite(null)).toMatchObject({ ok: false });
  });

  it('gives a secure-link hint for http', () => {
    expect(validateDiscordInvite('http://discord.gg/abc123')).toEqual({ ok: false, error: 'Use a secure https:// link.' });
  });
});

describe('extract / strip / append', () => {
  it('finds an invite inside text', () => {
    expect(extractDiscordInvite('Add me! https://discord.com/invite/abc123 gl hf')).toBe('https://discord.gg/abc123');
    expect(extractDiscordInvite('no link here')).toBeNull();
    expect(extractDiscordInvite('http://discord.gg/abc123')).toBeNull();
    expect(extractDiscordInvite(null)).toBeNull();
  });

  it('strips the link and its label', () => {
    expect(stripDiscordInvite('Ranked grind\n\nDiscord: https://discord.gg/abc123')).toBe('Ranked grind');
    expect(stripDiscordInvite('https://discord.gg/abc123')).toBe('');
  });

  it('appends within the length limit', () => {
    const out = withDiscordInvite('x'.repeat(500), 'https://discord.gg/abc123', 500);
    expect(out.length).toBeLessThanOrEqual(500);
    expect(extractDiscordInvite(out)).toBe('https://discord.gg/abc123');
    expect(withDiscordInvite(' hi ', null, 500)).toBe('hi');
    expect(withDiscordInvite('', 'https://discord.gg/abc123', 500)).toBe('Discord: https://discord.gg/abc123');
  });

  it('only opens validated invites', () => {
    expect(isOpenableDiscordUrl('https://discord.gg/abc123')).toBe(true);
    expect(isOpenableDiscordUrl('https://example.com')).toBe(false);
    expect(isOpenableDiscordUrl(null)).toBe(false);
  });
});

describe('party voice_link', () => {
  const base = { party_id: 'p', leader_id: 'l', members: [], invites: [] };
  it('keeps a valid invite and drops anything else', () => {
    expect(normaliseParty({ ...base, voice_link: 'https://discord.gg/abc123' })?.voice_link).toBe('https://discord.gg/abc123');
    expect(normaliseParty({ ...base, voice_link: 'https://evil.com/x' })?.voice_link).toBeNull();
    expect(normaliseParty(base)?.voice_link).toBeNull();
  });
});
