import {
  barHeights,
  changeLabel,
  creatorTeaser,
  followButtonLabel,
  parseCreatorStats,
  parseFollowRows,
  parseFollowSummary,
  shortDay,
  toggledFollow,
} from '../logic';

describe('follow summary', () => {
  it('parses the server shape and keeps a hidden count as null', () => {
    expect(parseFollowSummary({ followers: 12, following: 3, hidden: false, i_follow: true, follows_me: false, can_follow: true })).toEqual({
      followers: 12,
      following: 3,
      hidden: false,
      i_follow: true,
      follows_me: false,
      can_follow: true,
    });
    expect(parseFollowSummary({ followers: null, hidden: true })?.followers).toBeNull();
    expect(parseFollowSummary(null)).toBeNull();
    expect(parseFollowSummary('x')).toBeNull();
  });

  it('labels the button like Instagram', () => {
    expect(followButtonLabel({ i_follow: false, follows_me: false })).toBe('Follow');
    expect(followButtonLabel({ i_follow: false, follows_me: true })).toBe('Follow back');
    expect(followButtonLabel({ i_follow: true, follows_me: true })).toBe('Following');
  });

  it('toggles optimistically without going below zero or revealing a hidden count', () => {
    const base = { followers: 0, following: 0, hidden: false, i_follow: true, follows_me: false, can_follow: true };
    expect(toggledFollow(base)).toMatchObject({ i_follow: false, followers: 0 });
    expect(toggledFollow({ ...base, i_follow: false, followers: 4 })).toMatchObject({ i_follow: true, followers: 5 });
    expect(toggledFollow({ ...base, followers: null }).followers).toBeNull();
  });
});

describe('creator stats', () => {
  it('parses numbers defensively', () => {
    const s = parseCreatorStats({
      days: 7,
      since: '2026-12-21',
      clips: '3',
      views: 40,
      views_period: -1,
      daily: [{ day: '2026-12-21', views: 2 }, null, { day: '2026-12-22', views: 'x' }],
      top_clips: [{ id: 'c1', title: 'Ace', platform: 'youtube', video_id: 'v', thumb: '', views_period: 9 }, { title: 'no id' }],
    });
    expect(s).toMatchObject({ days: 7, clips: 3, views: 40, views_period: 0, followers: 0 });
    expect(s?.daily).toEqual([
      { day: '2026-12-21', views: 2 },
      { day: '2026-12-22', views: 0 },
    ]);
    expect(s?.top_clips).toHaveLength(1);
    expect(s?.top_clips[0]).toMatchObject({ id: 'c1', thumb: null, views_period: 9, gg_count: 0 });
    expect(parseCreatorStats(null)).toBeNull();
  });

  it('scales the chart to the busiest day', () => {
    expect(barHeights([{ views: 0 }, { views: 5 }, { views: 10 }])).toEqual([0, 0.5, 1]);
    expect(barHeights([{ views: 0 }, { views: 0 }])).toEqual([0, 0]);
  });

  it('words changes and teasers', () => {
    expect(changeLabel(0, 7)).toBeNull();
    expect(changeLabel(3, 7)).toBe('+3 this week');
    expect(changeLabel(3, 30)).toBe('+3 in 30 days');
    expect(creatorTeaser(null)).toBe('Views, GGs and followers for your clips');
    expect(creatorTeaser({ clips: 0, views_period: 0, days: 7 })).toBe('Post a clip to start seeing views');
    expect(creatorTeaser({ clips: 2, views_period: 1, days: 7 })).toBe('1 view this week');
    expect(creatorTeaser({ clips: 2, views_period: 1234, days: 7 })).toBe('1,234 views this week');
    expect(shortDay('2026-12-21')).toBe('21 Dec');
    expect(shortDay('nope')).toBe('');
  });
});

describe('follow lists', () => {
  it('keeps well-formed rows only', () => {
    const rows = parseFollowRows([
      { profile: { id: 'a', username: 'kira', display_name: '', avatar_url: null }, followed_at: '2026-12-27T10:00:00Z', mutual: true },
      { profile: null },
      'x',
    ]);
    expect(rows).toEqual([
      { profile: { id: 'a', username: 'kira', display_name: 'kira', avatar_url: null }, followed_at: '2026-12-27T10:00:00Z', mutual: true },
    ]);
    expect(parseFollowRows(null)).toEqual([]);
  });
});
