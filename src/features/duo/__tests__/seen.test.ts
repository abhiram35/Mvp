import AsyncStorage from '@react-native-async-storage/async-storage';
import { readSeen, recordSeen, resetSeenCacheForTests } from '../seen';

beforeEach(async () => {
  await AsyncStorage.clear();
  resetSeenCacheForTests();
});

describe('duo seen memory', () => {
  it('starts empty and records players in the order shown', async () => {
    expect(await readSeen('me', 'valorant')).toEqual([]);
    await recordSeen('me', 'valorant', 'a');
    await recordSeen('me', 'valorant', 'b');
    await recordSeen('me', 'valorant', 'a');
    expect(await readSeen('me', 'valorant')).toEqual(['b', 'a']);
  });

  it('keeps games and accounts apart', async () => {
    await recordSeen('me', 'valorant', 'a');
    expect(await readSeen('me', 'cs2')).toEqual([]);
    expect(await readSeen('someone-else', 'valorant')).toEqual([]);
  });

  it('survives an app restart', async () => {
    await recordSeen('me', 'valorant', 'a');
    resetSeenCacheForTests();
    expect(await readSeen('me', 'valorant')).toEqual(['a']);
  });

  it('treats unreadable storage as nothing seen', async () => {
    await AsyncStorage.setItem('gg.duoSeen.v1.me.valorant', '{broken');
    expect(await readSeen('me', 'valorant')).toEqual([]);
  });
});
