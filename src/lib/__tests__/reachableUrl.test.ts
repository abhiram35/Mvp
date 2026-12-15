import { reachableUrl } from '../reachableUrl';

const FILE = 'https://swjjkryldavijgohiphy.supabase.co/storage/v1/object/public/avatars/u/1.png?t=2';

describe('reachableUrl', () => {
  it('sends Supabase file links through the relay', () => {
    expect(reachableUrl(FILE, 'https://vinq-relay.example.workers.dev')).toBe(
      'https://vinq-relay.example.workers.dev/storage/v1/object/public/avatars/u/1.png?t=2',
    );
  });
  it('leaves links alone when the app talks to Supabase directly', () => {
    expect(reachableUrl(FILE, 'https://swjjkryldavijgohiphy.supabase.co')).toBe(FILE);
  });
  it('never rewrites other hosts, non-storage paths or bad bases', () => {
    const relay = 'https://r.example.dev';
    expect(reachableUrl('https://cdn.discordapp.com/a.png', relay)).toBe('https://cdn.discordapp.com/a.png');
    expect(reachableUrl('https://swjjkryldavijgohiphy.supabase.co/rest/v1/x', relay)).toBe('https://swjjkryldavijgohiphy.supabase.co/rest/v1/x');
    expect(reachableUrl('https://evil.supabase.co.example/storage/v1/x', relay)).toBe('https://evil.supabase.co.example/storage/v1/x');
    expect(reachableUrl(FILE, 'not a url')).toBe(FILE);
    expect(reachableUrl(FILE, 'http://r.example.dev')).toBe(FILE);
    expect(reachableUrl(null, relay)).toBeNull();
  });
});
