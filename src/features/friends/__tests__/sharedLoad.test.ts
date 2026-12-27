import { markFriendshipsChanged, sharedFriendshipLoad } from '../hooks';

describe('shared friendship loads', () => {
  it('shares one request between hooks mounting together', async () => {
    const load = jest.fn().mockResolvedValue([]);
    await Promise.all([sharedFriendshipLoad('a|true', load, 10_000), sharedFriendshipLoad('a|true', load, 10_500)]);
    expect(load).toHaveBeenCalledTimes(1);
  });
  it('loads again after a few seconds', async () => {
    const load = jest.fn().mockResolvedValue([]);
    await sharedFriendshipLoad('b|true', load, 20_000);
    await sharedFriendshipLoad('b|true', load, 24_000);
    expect(load).toHaveBeenCalledTimes(2);
  });
  it('a change makes earlier loads stale, once', async () => {
    const load = jest.fn().mockResolvedValue([]);
    await sharedFriendshipLoad('c|true', load, 30_000);
    markFriendshipsChanged(30_100);
    await sharedFriendshipLoad('c|true', load, 30_200);
    await sharedFriendshipLoad('c|true', load, 30_300);
    expect(load).toHaveBeenCalledTimes(2);
  });
  it('a failed load is not reused', async () => {
    const load = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue([]);
    await expect(sharedFriendshipLoad('d|true', load, 40_000)).rejects.toThrow('offline');
    await sharedFriendshipLoad('d|true', load, 40_100);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
