// Rows for the Recruit board: a team's opening, a player looking for a team. They sit on the
// screen background split by hairlines (DESIGN_SYSTEM "fewer boxes"); the role line is the one
// coloured text, and the action sits under the text so long team names never squeeze it.
import { Ionicons } from '@expo/vector-icons';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Avatar, Button, Text } from '../../components/ui';
import { fontSize, spacing, useDesign, useTheme } from '../../theme';
import { timeAgo } from '../clips/logic';
import { TeamTag } from './components';
import { areaLabel } from './logic';
import { leaveFirstText, roleLabel, rolesLine, rosterLine, spotsLabel, type ApplyState, type InviteState } from './recruit';
import { serversLine } from './servers';
import type { BoardOpening, FreeAgent } from './types';

function RowShell({ leading, children, onPress, label }: { leading: React.ReactNode; children: React.ReactNode; onPress: () => void; label: string }) {
  const d = useDesign();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: d.surface.raised }]}
    >
      {leading}
      <View style={s.body}>{children}</View>
      <View style={[s.divider, { backgroundColor: d.hairline }]} />
    </Pressable>
  );
}

function Note({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <Text variant="caption" numberOfLines={3} style={s.note}>
      “{text}”
    </Text>
  );
}

/** Quiet status under a row (no button): applied, your listing, on another team… */
function StatusLine({ icon, text, accent }: { icon: React.ComponentProps<typeof Ionicons>['name']; text: string; accent?: boolean }) {
  const t = useTheme();
  const d = useDesign();
  const color = accent ? d.primaryText : t.colors.textMuted;
  return (
    <View style={s.status}>
      <Ionicons name={icon} size={15} color={color} accessibilityElementsHidden />
      <Text variant="caption" style={{ color, flex: 1, fontFamily: accent ? t.fonts.bodyBold : t.fonts.body }}>
        {text}
      </Text>
    </View>
  );
}

export const OpeningRow = memo(function OpeningRow({
  opening,
  state,
  gameName,
  now,
  onPress,
  onApply,
}: {
  opening: BoardOpening;
  state: ApplyState;
  gameName?: string | null;
  now: number;
  onPress: () => void;
  onApply: () => void;
}) {
  const t = useTheme();
  const d = useDesign();
  const team = opening.team;
  const where = serversLine(team.servers) ?? areaLabel(team.region);
  const need = [opening.role === 'any' ? 'Any role' : roleLabel(opening.role), spotsLabel(opening.spots_left), opening.mic ? 'Mic needed' : null]
    .filter(Boolean)
    .join(' · ');
  const meta = [rosterLine(opening.members), where, opening.applicants > 0 ? `${opening.applicants} applied` : null, timeAgo(opening.bumped_at, now)]
    .filter(Boolean)
    .join(' · ');
  return (
    <RowShell
      leading={<TeamTag team={team} size={44} highlight={state.kind === 'mine'} />}
      onPress={onPress}
      label={`${team.name}, needs ${need}. ${meta}${opening.note ? `. ${opening.note}` : ''}`}
    >
      <Text numberOfLines={1} style={{ color: t.colors.text, fontFamily: t.fonts.bodyBold, fontSize: fontSize.md }}>
        {`${team.name} [${team.tag}]`}
      </Text>
      <Text variant="label" style={{ color: d.primaryText, fontFamily: t.fonts.bodyBold }}>
        {`Needs ${need}`}
      </Text>
      <Text variant="caption" numberOfLines={2}>
        {meta}
      </Text>
      <Note text={opening.note} />
      {state.kind === 'apply' ? (
        <Button title="Apply" icon="paper-plane-outline" size="sm" variant="secondary" style={s.action} onPress={onApply} accessibilityLabel={`Apply to ${team.name}`} />
      ) : state.kind === 'pending' ? (
        <StatusLine icon="checkmark-circle" text="Applied · waiting for the captain" accent />
      ) : state.kind === 'declined' ? (
        <StatusLine icon="close-circle-outline" text="They went with other players this time" />
      ) : state.kind === 'mine' ? (
        <StatusLine icon="shield-half-outline" text="Your team's listing · tap to manage" />
      ) : (
        <StatusLine icon="lock-closed-outline" text={leaveFirstText(state.tag, gameName, 'apply')} />
      )}
    </RowShell>
  );
});

export const FreeAgentRow = memo(function FreeAgentRow({
  agent,
  state,
  name,
  now,
  busy,
  onPress,
  onInvite,
  onEdit,
}: {
  agent: FreeAgent;
  state: InviteState;
  /** Display name (blocked / deleted players are already filtered out by the server). */
  name: string;
  now: number;
  busy?: boolean;
  onPress: () => void;
  onInvite: (teamId: string) => void;
  onEdit: () => void;
}) {
  const t = useTheme();
  const d = useDesign();
  const roles = [rolesLine(agent.roles), agent.mic ? 'Mic' : null].filter(Boolean).join(' · ');
  const where = serversLine(agent.servers) ?? (agent.profile.region ? areaLabel(agent.profile.region) : null);
  const meta = [agent.profile.username ? `@${agent.profile.username}` : null, where, timeAgo(agent.bumped_at, now)].filter(Boolean).join(' · ');
  return (
    <RowShell
      leading={<Avatar uri={agent.profile.avatar_url} name={name} size={44} highlight={agent.is_me} />}
      onPress={agent.is_me ? onEdit : onPress}
      label={`${name}, looking for a team, plays ${roles}. ${meta}${agent.note ? `. ${agent.note}` : ''}`}
    >
      <Text numberOfLines={1} style={{ color: t.colors.text, fontFamily: t.fonts.bodyBold, fontSize: fontSize.md }}>
        {agent.is_me ? `${name} (you)` : name}
      </Text>
      <Text variant="label" style={{ color: d.primaryText, fontFamily: t.fonts.bodyBold }}>
        {roles}
      </Text>
      <Text variant="caption" numberOfLines={2}>
        {meta}
      </Text>
      <Note text={agent.note} />
      {state.kind === 'invite' ? (
        <Button
          title={`Invite to ${state.tag}`}
          icon="person-add-outline"
          size="sm"
          variant="secondary"
          style={s.action}
          loading={busy}
          onPress={() => onInvite(state.teamId)}
          accessibilityLabel={`Invite ${name} to your team`}
        />
      ) : state.kind === 'invited' ? (
        <StatusLine icon="checkmark-circle" text="Invited · waiting for them" accent />
      ) : state.kind === 'me' ? (
        <StatusLine icon="create-outline" text="Your post · tap to edit or close" />
      ) : null}
    </RowShell>
  );
});

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: spacing.lg },
  body: { flex: 1, minWidth: 0, gap: 2 },
  note: { marginTop: spacing.xs },
  action: { alignSelf: 'flex-start', marginTop: spacing.sm },
  status: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.sm },
  divider: { position: 'absolute', left: spacing.lg + 44 + spacing.md, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
});
