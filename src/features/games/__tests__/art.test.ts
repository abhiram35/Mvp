import {
  gameArtUrl,
  gameCategory,
  groupByCategory,
  isSquadable,
  isSteamAppId,
  isSteamAssetUrl,
  pickHeaderImage,
  steamArtCandidates,
  steamHeaderUrl,
  tileLabel,
  tilePalette,
} from '../art';

describe('game art', () => {
  it('prefers a self-hosted logo, then Steam art, else null', () => {
    expect(gameArtUrl({ logo_url: 'https://x.supabase.co/a.png', steam_appid: 730 })).toBe('https://x.supabase.co/a.png');
    expect(gameArtUrl({ logo_url: null, steam_appid: 730 })).toBe(steamHeaderUrl(730));
    expect(gameArtUrl({ logo_url: null, steam_appid: null })).toBeNull();
    expect(gameArtUrl(undefined)).toBeNull();
  });

  it('groups games by category in display order and skips empty groups', () => {
    const groups = groupByCategory([
      { id: 'a', category: 'story' as const },
      { id: 'b', category: 'competitive' as const },
      { id: 'c', category: 'story' as const },
    ]);
    expect(groups.map((g) => g.category)).toEqual(['competitive', 'story']);
    expect(groups[1].games.map((g) => g.id)).toEqual(['a', 'c']);
  });
});

describe('category / squadable fallbacks (database not migrated yet)', () => {
  it('puts games with a missing or unknown category under competitive', () => {
    const groups = groupByCategory([
      { id: 'a' } as { id: string; category?: string },
      { id: 'b', category: 'something_new' },
      { id: 'c', category: 'story' },
      { id: 'd', category: null },
    ]);
    expect(groups.map((g) => g.category)).toEqual(['competitive', 'story']);
    expect(groups[0].games.map((g) => g.id)).toEqual(['a', 'b', 'd']);
  });

  it('gameCategory and isSquadable default sensibly', () => {
    expect(gameCategory(undefined)).toBe('competitive');
    expect(gameCategory({ category: 'casual' })).toBe('casual');
    expect(isSquadable({})).toBe(true);
    expect(isSquadable({ squadable: undefined })).toBe(true);
    expect(isSquadable({ squadable: false })).toBe(false);
    expect(isSquadable(undefined)).toBe(true);
  });
});

describe('Steam art addresses', () => {
  it('tries the old address, then the newer one', () => {
    expect(steamArtCandidates(730)).toEqual([
      'https://cdn.cloudflare.steamstatic.com/steam/apps/730/header.jpg',
      'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/730/header.jpg',
    ]);
  });

  it('only accepts https images on Steam’s CDN', () => {
    const hashed =
      'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3768760/02b4d5a10e71ab41ed0258064800f9414852e90d/header_alt_assets_6.jpg?t=1796919836';
    expect(isSteamAssetUrl(hashed)).toBe(true);
    expect(isSteamAssetUrl('http://shared.akamai.steamstatic.com/a.jpg')).toBe(false);
    expect(isSteamAssetUrl('https://steamstatic.com.evil.example/a.jpg')).toBe(false);
    expect(isSteamAssetUrl('https://evil.example/?x=.steamstatic.com/a.jpg')).toBe(false);
    expect(isSteamAssetUrl('https://cdn.akamai.steamstatic.com/a b.jpg')).toBe(false);
    expect(isSteamAssetUrl(`https://cdn.akamai.steamstatic.com/${'a'.repeat(1000)}`)).toBe(false);
    expect(isSteamAssetUrl(42)).toBe(false);
  });

  it('reads header_image from an appdetails response', () => {
    const url = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/3768760/abc/header.jpg?t=1';
    expect(pickHeaderImage({ 3768760: { success: true, data: { header_image: url } } }, 3768760)).toBe(url);
    expect(pickHeaderImage({ 3768760: { success: false } }, 3768760)).toBeNull();
    expect(pickHeaderImage({ 3768760: { success: true, data: { header_image: 'https://evil.example/x.jpg' } } }, 3768760)).toBeNull();
    expect(pickHeaderImage({ 1: { success: true, data: { header_image: url } } }, 3768760)).toBeNull();
    expect(pickHeaderImage(null, 1)).toBeNull();
  });

  it('accepts only real app ids', () => {
    expect(isSteamAppId(730)).toBe(true);
    expect(isSteamAppId(0)).toBe(false);
    expect(isSteamAppId(1.5)).toBe(false);
    expect(isSteamAppId('730')).toBe(false);
    expect(isSteamAppId(2 ** 31)).toBe(false);
  });
});

describe('art tiles', () => {
  it('gives known games their own colours and wordmark', () => {
    expect(tilePalette('valorant').from).toBe('#FF4655');
    expect(tileLabel('valorant', 'VALORANT')).toBe('VALORANT');
    expect(tileLabel('free_fire_max', 'Free Fire MAX')).toBe('FREE FIRE');
  });

  it('uses a steady hex palette for other games', () => {
    const a = tilePalette('007 First Light');
    expect(a).toEqual(tilePalette('007 First Light'));
    expect(a.from).toMatch(/^#[0-9a-f]{6}$/);
    expect(a.to).toMatch(/^#[0-9a-f]{6}$/);
    expect(tilePalette(undefined).from).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('shortens long names to initials, keeps short ones', () => {
    expect(tileLabel(undefined, 'Hades')).toBe('HADES');
    expect(tileLabel(undefined, '007 First Light')).toBe('007FL');
    expect(tileLabel(undefined, 'Grand Theft Auto V Online')).toBe('GTAVO');
    expect(tileLabel(undefined, 'Call of Duty: Black Ops 6')).toBe('CDBO6');
    expect(tileLabel(undefined, "Marvel's Spider-Man 2")).toBe('MSM2');
    expect(tileLabel(undefined, 'Counter-Strike 2')).toBe('CS2');
    expect(tileLabel(undefined, '')).toBe('GAME');
    expect(tileLabel(undefined, '★★★')).toBe('GAME');
  });
});
