// Achievement badges on profiles, worked out from numbers the profile already has (no new tables):
// friends, games, clips, followers, level, rank, solutions, good ratings. Pure, for tests.
import type { IconName } from '../../components/ui';

export interface AchievementInput {
  games: number;
  friends: number | null;
  followers: number | null;
  clips: number | null;
  level: number | null;
  rank: string | null;
  solutions: number | null;
  goodRatings: number | null;
}

export interface Achievement {
  id: string;
  title: string;
  /** What it's for ("Have 3 friends"). */
  goal: string;
  icon: IconName;
  color: string;
  unlocked: boolean;
  /** 0–1 towards unlocking. */
  progress: number;
  /** "2 more friends" while locked; null once unlocked or when unknown. */
  remaining: string | null;
}

function count(have: number | null, need: number, one: string, many: string): Pick<Achievement, 'unlocked' | 'progress' | 'remaining'> {
  if (have === null) return { unlocked: false, progress: 0, remaining: null };
  const left = Math.max(0, need - have);
  return {
    unlocked: left === 0,
    progress: Math.max(0, Math.min(1, have / need)),
    remaining: left === 0 ? null : `${left} more ${left === 1 ? one : many}`,
  };
}

export function achievements(i: AchievementInput): Achievement[] {
  const list: Achievement[] = [
    { id: 'squad', title: 'Squad Up', goal: 'Have 3 friends on Vinq', icon: 'people', color: '#22D3EE', ...count(i.friends, 3, 'friend', 'friends') },
    { id: 'ranked', title: 'Ranked', goal: 'Add a rank to your main game', icon: 'ribbon', color: '#F2B705', unlocked: !!i.rank, progress: i.rank ? 1 : 0, remaining: i.rank ? null : 'Add your rank in Edit profile' },
    { id: 'collector', title: 'Collector', goal: 'Add 10 games to your profile', icon: 'albums', color: '#A78BFA', ...count(i.games, 10, 'game', 'games') },
    { id: 'camera', title: 'On Camera', goal: 'Share your first clip', icon: 'videocam', color: '#FB7185', ...count(i.clips, 1, 'clip', 'clips') },
    { id: 'reel', title: 'Highlight Reel', goal: 'Share 10 clips', icon: 'film', color: '#F472B6', ...count(i.clips, 10, 'clip', 'clips') },
    { id: 'helper', title: 'Clutch Helper', goal: 'Have a reply marked as the answer', icon: 'bulb', color: '#34D399', ...count(i.solutions, 1, 'answer', 'answers') },
    { id: 'vibes', title: 'Good Vibes', goal: 'Get 5 good ratings from teammates', icon: 'happy', color: '#4ADE80', ...count(i.goodRatings, 5, 'good rating', 'good ratings') },
    { id: 'fans', title: 'Fan Club', goal: 'Reach 10 followers', icon: 'heart', color: '#F43F5E', ...count(i.followers, 10, 'follower', 'followers') },
    { id: 'veteran', title: 'Veteran', goal: 'Reach level 5', icon: 'star', color: '#FACC15', ...count(i.level, 5, 'level', 'levels') },
  ];
  // Unlocked first, then the closest to unlocking.
  return list
    .map((a, index) => ({ a, index }))
    .sort((x, y) => Number(y.a.unlocked) - Number(x.a.unlocked) || y.a.progress - x.a.progress || x.index - y.index)
    .map(({ a }) => a);
}
