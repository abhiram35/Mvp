// Compact party pill in the Play header: member avatars, "Party 2/5" and a ready dot. Tapping it
// opens the party / lobby view. With no party it reads "Start a party".
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { Avatar, Badge, Text } from '../../components/ui';
import { useNow } from '../../lib/hooks';
import { scriptTextStyle, useLanguage, useT } from '../../lib/i18n';
import { spacing, useDesign, useTheme } from '../../theme';
import type { PartyState } from '../party/api';
import { activeIncomingInvites, memberCount, withoutExpiredInvites } from '../party/logic';
import { PARTY_SIZE } from '../party/types';

const AVATAR = 28;
const MAX_FACES = 3;

export function PartyPill({ partyState, onPress }: { partyState: PartyState; onPress: () => void }) {
  const t = useTheme();
  const d = useDesign();
  const T = useT();
  const lang = useLanguage();
  const now = useNow(30_000);
  if (partyState.unavailable) return null;

  const party = withoutExpiredInvites(partyState.party, now);
  const invites = activeIncomingInvites(partyState.incoming, party?.party_id ?? null, now).length;
  const n = memberCount(party);
  const members = party?.members ?? [];
  const solo = n <= 1;
  const allReady = !solo && members.length > 0 && members.every((m) => m.ready);
  const base = solo ? T('play.hub.startPartyA11y') : T('play.partyBar.a11y', { n, max: PARTY_SIZE });
  const label = [base, invites > 0 ? T('play.partyBar.invites', { count: invites }) : null, allReady ? T('play.hub.partyReadyA11y') : null].filter(Boolean).join(' ');

  return (
    <Pressable
      onPress={onPress}
      testID="party-pill"
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [s.pill, { backgroundColor: pressed ? d.surface.high : d.surface.raised }]}
    >
      {solo ? (
        <View style={[s.soloIcon, { backgroundColor: d.chip.bg }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Ionicons name="person-add-outline" size={16} color={t.colors.text} />
        </View>
      ) : (
        <View style={s.faces} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {members.slice(0, MAX_FACES).map((m, i) => (
            <View key={m.profile_id} style={[s.face, i > 0 && { marginLeft: -8 }, { borderColor: d.surface.raised, borderRadius: (AVATAR + 4) / 2 }]}>
              <Avatar uri={m.avatar_url} name={m.display_name} size={AVATAR} />
            </View>
          ))}
        </View>
      )}
      <Text variant="strong" numberOfLines={1} style={[s.text, scriptTextStyle(lang, 14)]}>
        {solo ? T('play.hub.startParty') : T('play.partyBar.title', { n, max: PARTY_SIZE })}
      </Text>
      {invites > 0 ? <Badge count={invites} /> : allReady ? <View style={[s.dot, { backgroundColor: t.colors.accent }]} importantForAccessibility="no" /> : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 44,
    maxWidth: '62%',
    paddingVertical: 6,
    paddingLeft: 6,
    paddingRight: spacing.md,
    borderRadius: 999,
  },
  soloIcon: { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2, alignItems: 'center', justifyContent: 'center' },
  faces: { flexDirection: 'row', alignItems: 'center' },
  face: { borderWidth: 2, overflow: 'hidden' },
  text: { fontSize: 14, lineHeight: 20, flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
