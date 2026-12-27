import { Ionicons } from '@expo/vector-icons';
import { memo } from 'react';
import { StyleSheet, Text as RNText, View } from 'react-native';
import { Button, Card, Text } from '../../components/ui';
import { t as translate, useLanguage, useT } from '../../lib/i18n';
import { designTokens, ensureContrast, fontSize, makeStyles, spacing, useTheme } from '../../theme';
import { areaLabel, displayStatus, FORMAT_LABELS, formatScrimTime, isStreamingNow, startsIn, STATUS_LABELS, streamPlatform, type DisplayStatus } from './logic';
import { serverLabel } from './servers';
import type { Scrim, Team } from './types';

/** Tag letters fit their badge: 2 to 5 letters, in wide and narrow display fonts. */
function tagSize(size: number, letters: number, font: string): number {
  const k = letters <= 2 ? 0.38 : letters === 3 ? 0.31 : letters === 4 ? 0.245 : 0.2;
  return size * (/Anton|Condensed/.test(font) ? Math.min(0.38, k * 1.3) : k);
}

/** Square team tag, e.g. [VNQ]. */
export function TeamTag({ team, size = 44, highlight }: { team: Pick<Team, 'tag'> | null; size?: number; highlight?: boolean }) {
  const t = useTheme();
  const tag = team?.tag ?? '?';
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: t.shape.round ? size / 2 : t.radius.sm,
        backgroundColor: highlight ? t.colors.primary : t.colors.panel,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      <RNText
        numberOfLines={1}
        adjustsFontSizeToFit
        style={{ fontFamily: t.fonts.display, fontSize: tagSize(size, tag.length, t.fonts.display), color: highlight ? t.colors.onPrimary : t.colors.onPanel, paddingHorizontal: 2 }}
      >
        {tag}
      </RNText>
    </View>
  );
}

/** "LIVE · YouTube" pill for scrims being streamed right now. */
export function LivePill({ url }: { url: string }) {
  const t = useTheme();
  const T = useT();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: ensureContrast(t.colors.danger, ['#FFFFFF'], 4.5), borderRadius: t.radius.sm, paddingHorizontal: spacing.sm, paddingVertical: 2 }}>
      <Ionicons name="radio" size={12} color="#FFFFFF" />
      <RNText style={{ fontFamily: t.fonts.bodyBold, fontSize: fontSize.xs, color: '#FFFFFF', letterSpacing: 0.5 }}>{T('scrims.liveStream', { platform: streamPlatform(url) })}</RNText>
    </View>
  );
}

/** Small coloured status label. */
export function StatusPill({ status }: { status: DisplayStatus }) {
  const t = useTheme();
  const strong = status === 'open' || status === 'live' || status === 'booked';
  const bad = status === 'disputed' || status === 'no_show' || status === 'cancelled';
  const bg = strong ? t.colors.primary : bad ? t.colors.surfaceRaised : t.colors.surfaceRaised;
  const fg = strong ? t.colors.onPrimary : bad ? t.colors.danger : t.colors.textMuted;
  return (
    <View style={{ backgroundColor: bg, borderRadius: t.radius.sm, paddingHorizontal: spacing.sm, paddingVertical: 2 }}>
      <RNText style={{ fontFamily: t.fonts.bodyBold, fontSize: fontSize.xs, color: fg, letterSpacing: 0.5, textTransform: 'uppercase' }}>{STATUS_LABELS[status]}</RNText>
    </View>
  );
}

export function teamLabel(team: Pick<Team, 'name' | 'tag'> | null): string {
  return team ? `${team.name} [${team.tag}]` : translate('scrims.openSlot');
}

/** A scrim in a list: time, the two teams, format, region, rank range, status. */
export const ScrimCard = memo(function ScrimCard({
  scrim,
  gameName,
  now,
  onPress,
  mine,
  onChallenge,
  challenging,
  challengedTeam,
}: {
  scrim: Scrim;
  gameName?: string;
  now: number;
  onPress: () => void;
  /** One of my teams is in it: highlight it. */
  mine?: boolean;
  /** Shows a Challenge button (I captain a team that can take this slot). */
  onChallenge?: () => void;
  challenging?: boolean;
  /** For a challenge sent to one of my teams: shown on the right instead of "Open slot". */
  challengedTeam?: Team | null;
}) {
  const t = useTheme();
  const s = useStyles();
  const T = useT();
  useLanguage(); // re-render this memoised card when the language changes
  const status = displayStatus(scrim, now);
  const ranks = scrim.rank_min || scrim.rank_max ? `${scrim.rank_min ?? 'Any'} – ${scrim.rank_max ?? 'Any'}` : T('scrims.anyRank');
  const when = formatScrimTime(scrim.scheduled_at, now);
  const live = isStreamingNow(scrim, now);
  const right = scrim.opponent ?? challengedTeam ?? null;
  return (
    <Card
      onPress={onPress}
      testID="scrim-card"
      style={s.card}
      accessibilityLabel={`${teamLabel(scrim.host)} versus ${scrim.opponent ? teamLabel(scrim.opponent) : T('scrims.openSlot')}, ${when}, ${FORMAT_LABELS[scrim.format]}, ${scrim.server ? `${serverLabel(scrim.server)} server` : areaLabel(scrim.region)}, ${ranks}, ${live ? 'live on stream' : STATUS_LABELS[status]}${scrim.stream_allowed && !live ? ', will be streamed' : ''}`}
    >
      <View style={s.top}>
        <Text variant="label" style={s.when}>
          {when}
          {status === 'open' || status === 'booked' ? ` · ${startsIn(scrim.scheduled_at, now)}` : ''}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
          {scrim.stream_allowed && !live ? <Ionicons name="videocam-outline" size={16} color={t.colors.textMuted} accessibilityElementsHidden /> : null}
          {live && scrim.stream_url ? <LivePill url={scrim.stream_url} /> : <StatusPill status={status} />}
        </View>
      </View>
      <View style={s.vsRow}>
        <View style={s.team}>
          <TeamTag team={scrim.host} size={38} highlight={mine} />
          {/* Two lines: "Delta North Esports" reads whole instead of "Delta No…". */}
          <Text variant="strong" numberOfLines={2} style={{ flexShrink: 1 }}>
            {scrim.host?.name ?? T('scrims.team')}
          </Text>
        </View>
        <Text style={s.vs}>{scrim.host_score !== null && scrim.opp_score !== null ? `${scrim.host_score} – ${scrim.opp_score}` : 'VS'}</Text>
        <View style={[s.team, s.teamRight]}>
          <Text variant="strong" numberOfLines={2} style={{ flexShrink: 1, textAlign: 'right' }} muted={!right}>
            {right?.name ?? T('scrims.openSlot')}
          </Text>
          <TeamTag team={right} size={38} highlight={!scrim.opponent && !!challengedTeam} />
        </View>
      </View>
      <Text variant="caption" style={s.meta}>
        {[gameName, FORMAT_LABELS[scrim.format], scrim.server ? `${serverLabel(scrim.server)} server` : areaLabel(scrim.region), ranks].filter(Boolean).join(' · ')}
      </Text>
      {scrim.notes ? (
        <Text variant="caption" numberOfLines={2} style={{ marginTop: spacing.xs }}>
          “{scrim.notes}”
        </Text>
      ) : null}
      {scrim.challenged_team_id && scrim.status === 'open' ? (
        <View style={s.challengeRow}>
          <Ionicons name="flash" size={14} color={t.colors.primary} accessibilityElementsHidden />
          <Text variant="caption" style={{ color: designTokens(t).primaryText, fontFamily: t.fonts.bodyBold }}>
            {challengedTeam ? 'Challenged you · tap to answer' : 'Direct challenge'}
          </Text>
        </View>
      ) : null}
      {onChallenge && status === 'open' ? (
        <Button
          title={`Challenge ${scrim.host?.tag ?? 'them'}`}
          icon="flash"
          size="sm"
          variant="secondary"
          style={{ marginTop: spacing.md }}
          loading={challenging}
          onPress={onChallenge}
          accessibilityLabel={`Challenge ${teamLabel(scrim.host)} for this scrim`}
        />
      ) : null}
    </Card>
  );
});

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    card: { marginBottom: spacing.md },
    top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md },
    when: { color: t.colors.text, fontFamily: t.fonts.bodyBold },
    vsRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    team: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minWidth: 0 },
    teamRight: { justifyContent: 'flex-end' },
    vs: { fontFamily: t.fonts.display, fontSize: fontSize.md, color: t.colors.textMuted, minWidth: 32, textAlign: 'center' },
    meta: { marginTop: spacing.md, color: t.colors.textMuted },
    challengeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.sm },
  }),
);
