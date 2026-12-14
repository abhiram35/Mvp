// Compact party strip shown above the Duo and Compete sections, so the party stays visible
// wherever you are in the Play hub. Tapping it opens the Lobby section (the full party).
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { Avatar, Badge, Text } from '../../components/ui';
import { scriptTextStyle, useLanguage, useT } from '../../lib/i18n';
import { useNow } from '../../lib/hooks';
import { useUserId } from '../../providers/AuthProvider';
import { spacing, useDesign, useTheme } from '../../theme';
import type { PartyState } from '../party/api';
import { activeIncomingInvites, memberCount, withoutExpiredInvites } from '../party/logic';
import { PARTY_SIZE } from '../party/types';

const AVATAR = 28;

export function PartyBar({ partyState, onPress }: { partyState: PartyState; onPress: () => void }) {
  const t = useTheme();
  const d = useDesign();
  const T = useT();
  const lang = useLanguage();
  const myId = useUserId();
  const now = useNow(30_000);
  if (partyState.unavailable) return null;

  const party = withoutExpiredInvites(partyState.party, now);
  const invites = activeIncomingInvites(partyState.incoming, party?.party_id ?? null, now).length;
  const n = memberCount(party);
  const members = party?.members ?? [];
  const readyCount = members.filter((m) => m.ready).length;
  const solo = n <= 1;
  const detail = invites > 0 ? T('play.partyBar.invites', { count: invites }) : solo ? T('play.partyBar.solo') : readyCount > 0 ? T('play.partyBar.ready', { count: readyCount }) : null;
  const label = solo ? T('play.partyBar.soloA11y') : T('play.partyBar.a11y', { n, max: PARTY_SIZE });
  const a11y = invites > 0 ? `${label} ${T('play.partyBar.invites', { count: invites })}` : label;
  const soft = d.lang.corner === 'soft';

  return (
    <Pressable
      onPress={onPress}
      testID="party-bar"
      accessibilityRole="button"
      accessibilityLabel={a11y}
      style={({ pressed }) => [
        s.bar,
        { backgroundColor: pressed ? d.surface.high : d.surface.raised, borderRadius: soft ? 999 : t.radius.md },
      ]}
    >
      <View style={s.avatars} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {(members.length > 0 ? members : [{ profile_id: myId ?? 'me', display_name: '?', avatar_url: null }]).slice(0, PARTY_SIZE).map((m, i) => (
          <View key={m.profile_id} style={[s.avatarWrap, i > 0 && { marginLeft: -8 }, { borderColor: d.surface.raised, borderRadius: t.shape.round ? AVATAR / 2 + 2 : t.radius.sm }]}>
            <Avatar uri={m.avatar_url} name={m.display_name} size={AVATAR} />
          </View>
        ))}
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="strong" numberOfLines={1} style={scriptTextStyle(lang, 16)}>
          {T('play.partyBar.title', { n, max: PARTY_SIZE })}
        </Text>
        {detail ? (
          <Text variant="caption" numberOfLines={2} style={scriptTextStyle(lang, 12)}>
            {detail}
          </Text>
        ) : null}
      </View>
      {invites > 0 ? <Badge count={invites} /> : null}
      <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, marginHorizontal: spacing.lg, marginBottom: spacing.sm },
  avatars: { flexDirection: 'row', alignItems: 'center' },
  avatarWrap: { borderWidth: 2 },
});
