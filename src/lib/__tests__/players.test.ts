// Players in the other age group (or without the age step) come back as null embeds.
import { unknownProfile } from '../../features/chat/useConversation';
import { normaliseClip } from '../../features/clips/api';
import { normalisePostSummaries, normaliseReplyItems } from '../../features/community/api';
import { translatorFor } from '../i18n';
import { isHiddenPlayer, playerName } from '../players';

jest.mock('../supabase', () => ({ supabase: {}, errorMessage: String, pausedMessageFor: () => null }));
jest.mock('../../features/safety/blocks', () => ({ useBlockedIds: () => ({ blockedIds: new Set() }) }));
jest.mock('../../providers/AuthProvider', () => ({ useUserId: () => 'me' }));

const T = translatorFor('en');

describe('hidden players', () => {
  it('treats a missing or blank profile as hidden', () => {
    expect(isHiddenPlayer(null)).toBe(true);
    expect(isHiddenPlayer(undefined)).toBe(true);
    expect(isHiddenPlayer(unknownProfile('u1'))).toBe(true);
    expect(isHiddenPlayer({ username: 'ria', display_name: 'Ria' })).toBe(false);
  });

  it('names them neutrally, in the app language', () => {
    expect(playerName(null, T)).toBe('Player');
    expect(playerName(unknownProfile('u1'), translatorFor('hi'))).toBe('खिलाड़ी');
    expect(playerName({ username: 'ria', display_name: 'Ria' }, T)).toBe('Ria');
    expect(playerName({ username: 'ria', display_name: '' }, T)).toBe('ria');
  });

  it('keeps a clip with a null author, without a name or photo', () => {
    const clip = normaliseClip({ id: 'c', author_id: 'u1', url: 'https://youtu.be/c', platform: 'youtube', author: null });
    expect(clip?.author).toEqual({ id: 'u1', username: '', display_name: 'Player', avatar_url: null });
    expect(isHiddenPlayer(clip?.author)).toBe(true);
  });

  it('keeps community posts and replies with a null author', () => {
    const [post] = normalisePostSummaries([{ post: { id: 'p', author_id: 'u1', kind: 'discussion', title: 't', body: 'b' }, author: null }]);
    expect(post?.author).toMatchObject({ id: 'u1', username: '', avatar_url: null });
    const [reply] = normaliseReplyItems([{ reply: { id: 'r', post_id: 'p', author_id: 'u2', body: 'hi' }, author: null }]);
    expect(reply?.author).toMatchObject({ id: 'u2', username: '', avatar_url: null });
  });
});
