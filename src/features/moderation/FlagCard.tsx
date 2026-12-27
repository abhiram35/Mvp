import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, Card, Text } from '../../components/ui';
import type { ContentFlag, ContentFlagAction } from '../../lib/types';
import { designTokens, makeStyles, spacing, useTheme } from '../../theme';
import { timeAgo } from '../community/format';

/** Human label for a flag's source / category ("chat_message" → "Chat message"). */
export function humanise(value: string): string {
  const text = value.replace(/[_-]+/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

/** One text the automatic filter flagged, with the moderator actions. */
export function FlagCard({
  flag,
  busy,
  onAction,
}: {
  flag: ContentFlag;
  /** An action for this flag is running: disable all buttons. */
  busy: boolean;
  onAction: (flag: ContentFlag, action: ContentFlagAction) => void;
}) {
  const t = useTheme();
  const s = useStyles();
  const repeat = flag.flags_30d >= 3;
  return (
    <Card style={s.card}>
      <View style={s.headRow}>
        <Text variant="heading" style={s.flex} numberOfLines={2}>{humanise(flag.category)}</Text>
        <Text variant="caption">{timeAgo(flag.created_at)}</Text>
      </View>
      <Text variant="label">In: {humanise(flag.source)}</Text>

      <View style={s.preview}>
        <Text selectable>{flag.excerpt || '(empty)'}</Text>
      </View>

      <Pressable
        onPress={() => router.push({ pathname: '/user/[id]', params: { id: flag.profile_id } })}
        accessibilityRole="button"
        accessibilityLabel={`${flag.display_name}, @${flag.username}. Open profile`}
        style={({ pressed }) => [s.userRow, pressed && { backgroundColor: t.colors.surfaceRaised }]}
      >
        <View style={s.flex}>
          <Text variant="strong" numberOfLines={1}>{flag.display_name}</Text>
          <Text variant="caption" numberOfLines={1}>@{flag.username}</Text>
        </View>
        <Text variant="label" style={{ color: designTokens(t).primaryText }}>Profile</Text>
      </Pressable>

      <View style={s.counts}>
        <Text variant="label">Flags in total: <Text variant="strong">{flag.flags_total}</Text></Text>
        <Text variant="label">
          Flags (30 days):{' '}
          <Text variant="strong" style={repeat ? { color: t.colors.danger } : undefined}>{flag.flags_30d}</Text>
        </Text>
      </View>

      <View style={s.actions}>
        <Button size="sm" variant="secondary" title="Dismiss" disabled={busy} onPress={() => onAction(flag, 'dismiss')} backdrop={t.colors.surface} />
        <Button size="sm" variant="secondary" title="Warn" icon="alert-circle-outline" disabled={busy} onPress={() => onAction(flag, 'warn')} backdrop={t.colors.surface} />
        <Button size="sm" variant="danger" title="Ban 1d" accessibilityLabel="Ban for 1 day" disabled={busy} onPress={() => onAction(flag, 'ban_1d')} backdrop={t.colors.surface} />
        <Button size="sm" variant="danger" title="Ban 7d" accessibilityLabel="Ban for 7 days" disabled={busy} onPress={() => onAction(flag, 'ban_7d')} backdrop={t.colors.surface} />
      </View>
    </Card>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    card: { gap: spacing.sm, marginBottom: spacing.md },
    headRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    flex: { flex: 1 },
    preview: {
      backgroundColor: t.colors.bg,
      borderLeftWidth: 3,
      borderLeftColor: t.colors.danger,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    userRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48, paddingVertical: spacing.xs },
    counts: { gap: 2 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  }),
);
