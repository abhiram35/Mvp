import { Ionicons } from '@expo/vector-icons';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Avatar, Button, Card, Chip, ChipRow, LiveDot, Text } from '../../components/ui';
import { PLAY_STYLE_LABELS, type SquadmateMatch } from '../../lib/types';
import { useFilteredText, usePlayerName } from '../../lib/safety';
import { fontSize, makeStyles, spacing, useTheme } from '../../theme';
import { TrustStrip } from '../reputation/TrustStrip';
import { trustSummary } from '../reputation/trust';
import { OpenInDiscordButton } from '../party/DiscordButton';
import { extractDiscordInvite } from '../party/discord';
import type { SquadInviteState } from '../party/useSquadInvites';

/** Player card in the Duo finder: identity, big match %, shared languages, actions. */
export const SquadmateCard = memo(function SquadmateCard({
  match,
  onPress,
  onMessage,
  onSquadUp,
  squad,
}: {
  match: SquadmateMatch;
  onPress: () => void;
  onMessage: () => void;
  /** Invite them to my party. */
  onSquadUp: () => void;
  /** Invite in flight, or already sent (button shows "Invited"). */
  squad?: SquadInviteState;
}) {
  const t = useTheme();
  const s = useStyles();
  const { profile, game, match_score, shared_languages } = match;
  const clean = useFilteredText();
  const name = usePlayerName()(profile);
  const shared = new Set(shared_languages);
  const trust = trustSummary({ rank: game.rank, region: profile.region, languages: profile.languages, reputation: match.reputation });
  const otherLanguages = profile.languages.filter((l) => !shared.has(l));
  const isPlaying = game.play_status === 'playing';
  const discord = extractDiscordInvite(profile.bio);

  return (
    <Card style={s.card}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${match_score}% match${game.role ? `, ${game.role}` : ''}, ${trust.a11y}${isPlaying ? ', playing now' : ''}. View profile.`}
        style={({ pressed }) => [pressed && { opacity: 0.8 }]}
      >
        <View style={s.topRow}>
          <Avatar uri={profile.avatar_url} name={name} size={56} />
          <View style={s.identity}>
            <Text style={s.name} numberOfLines={1}>
              {name}
            </Text>
            <Text variant="caption" numberOfLines={1}>
              @{clean(profile.username)}
            </Text>
            {isPlaying ? (
              <View style={{ marginTop: 2 }}>
                <LiveDot label="Playing now" numberOfLines={1} />
              </View>
            ) : game.role ? (
              <Text variant="label" numberOfLines={1} style={{ marginTop: 2 }}>
                {game.role}
              </Text>
            ) : null}
            <TrustStrip rank={game.rank} region={profile.region} reputation={match.reputation} />
          </View>
          <View style={s.score} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Text style={s.scoreValue}>{match_score}%</Text>
            <Text variant="caption" style={s.scoreLabel}>
              match
            </Text>
          </View>
        </View>

        {profile.languages.length > 0 ? (
          <View style={s.langs}>
            <ChipRow>
              {shared_languages.map((l) => (
                <Chip key={l} label={l} icon="checkmark" selected />
              ))}
              {otherLanguages.map((l) => (
                <Chip key={l} label={l} />
              ))}
            </ChipRow>
          </View>
        ) : null}

        <View style={s.metaRow}>
          <View style={s.meta}>
            <Ionicons name="game-controller-outline" size={13} color={t.colors.textMuted} />
            <Text variant="caption" style={s.metaText}>
              {PLAY_STYLE_LABELS[profile.play_style] ?? profile.play_style}
            </Text>
          </View>
          <View style={s.meta} accessible accessibilityLabel={profile.has_mic ? 'Has a mic' : 'No mic'}>
            <Ionicons name={profile.has_mic ? 'mic' : 'mic-off-outline'} size={13} color={profile.has_mic ? t.colors.accent : t.colors.textFaint} />
            <Text variant="caption" style={[s.metaText, profile.has_mic && { color: t.colors.accent }]}>
              {profile.has_mic ? 'Mic' : 'No mic'}
            </Text>
          </View>
        </View>
      </Pressable>

      <View style={s.actions}>
        <Button
          title="Message"
          icon="chatbubble-ellipses-outline"
          variant="secondary"
          size="sm"
          onPress={onMessage}
          style={s.action}
          accessibilityLabel={`Message ${name}`}
        />
        {discord ? (
          <View style={s.action}>
            <OpenInDiscordButton url={discord} label="Discord" size="sm" subject={name} />
          </View>
        ) : null}
        <Button
          title={squad === 'sent' ? 'Invited' : t.words.squadUp}
          icon={squad === 'sent' ? 'checkmark' : 'flash'}
          variant={squad === 'sent' ? 'secondary' : 'primary'}
          size="sm"
          loading={squad === 'sending'}
          disabled={squad === 'sent'}
          onPress={onSquadUp}
          style={s.action}
          backdrop={t.colors.surface}
          accessibilityLabel={squad === 'sent' ? `Invited ${name} to your party` : `${t.words.squadUp} with ${name}: invite them to your party`}
        />
      </View>
    </Card>
  );
});

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    card: { marginBottom: spacing.md },
    topRow: { flexDirection: 'row', alignItems: 'center' },
    identity: { flex: 1, marginLeft: spacing.md, marginRight: spacing.sm },
    name: {
      fontFamily: t.fonts.heading,
      fontSize: fontSize.xl,
      color: t.colors.text,
      letterSpacing: t.shape.headingLetterSpacing,
      textTransform: t.shape.headingUppercase ? 'uppercase' : 'none',
    },
    score: { alignItems: 'flex-end', minWidth: 72 },
    scoreValue: { fontFamily: t.fonts.display, fontSize: fontSize.hero, lineHeight: 36, color: t.colors.primary },
    scoreLabel: {
      color: t.colors.textMuted,
      letterSpacing: t.shape.headingLetterSpacing,
      textTransform: t.shape.headingUppercase ? 'uppercase' : 'none',
    },
    langs: { marginTop: spacing.md },
    metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.md },
    meta: { flexDirection: 'row', alignItems: 'center' },
    metaText: { marginLeft: 3, color: t.colors.textMuted },
    actions: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.md,
      paddingTop: spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.colors.border,
    },
    action: { flex: 1, minHeight: 44 },
  }),
);
