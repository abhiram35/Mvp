import { normaliseClip } from '../api';

jest.mock('../../../lib/supabase', () => ({ supabase: {}, errorMessage: () => 'x' }));

const base = {
  id: 'c1', author_id: 'u1', game_id: 'valorant', url: 'https://x.supabase.co/storage/v1/object/public/clip-videos/u1/v.mp4',
  video_id: 'v', title: 'Ace on Ascent', caption: null, tournament_id: null, gg_count: 2, comment_count: 0,
  created_at: '2026-12-27T00:00:00Z', author: { id: 'u1', username: 'kira', display_name: 'Kira', avatar_url: null },
};

describe('normaliseClip with uploads', () => {
  it('keeps uploaded clips and their video fields', () => {
    const c = normaliseClip({ ...base, platform: 'upload', video_path: 'u1/v.mp4', thumb_path: 'u1/t.jpg', duration_s: '20.5', width: 720, height: 1280 });
    expect(c?.platform).toBe('upload');
    expect(c?.video_path).toBe('u1/v.mp4');
    expect(c?.thumb_path).toBe('u1/t.jpg');
    expect(c?.duration_s).toBe(20.5);
    expect(c?.width).toBe(720);
  });
  it('link clips carry no video fields', () => {
    const c = normaliseClip({ ...base, platform: 'youtube', url: 'https://youtu.be/abcdefghijk', video_id: 'abcdefghijk', video_path: 'u1/v.mp4' });
    expect(c?.platform).toBe('youtube');
    expect(c?.video_path).toBeUndefined();
  });
  it('still drops unknown platforms', () => {
    expect(normaliseClip({ ...base, platform: 'tiktok' })).toBeNull();
  });
});
