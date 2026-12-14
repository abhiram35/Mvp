// "Start here" card for the Clips tab: up to three first actions based on the player's main game.
// A raised card: kicker, title, plain rows with chevrons, a dismiss X.
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Text } from '../../components/ui';
import { scriptTextStyle, useLanguage, useT } from '../../lib/i18n';
import { spacing, useDesign, useTheme } from '../../theme';
import { logStartHereActionTapped } from '../telemetry';
import { startHereCopy, type StartHereAction, type StartHereState } from './logic';

function ActionRow({ action, first, onPress }: { action: StartHereAction; first: boolean; onPress: () => void }) {
  const t = useTheme();
  const d = useDesign();
  const T = useT();
  const lang = useLanguage();
  const copy = startHereCopy(T, action);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={action.done ? T('startHere.doneA11y', { title: copy.title }) : copy.title}
      accessibilityHint={copy.hint}
      testID={`start-here-${action.id}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        minHeight: 52,
        paddingVertical: spacing.sm,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: d.hairline,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View style={{ flex: 1 }}>
        <Text variant="strong" numberOfLines={2} style={[scriptTextStyle(lang, 16), action.done && { textDecorationLine: 'line-through', color: t.colors.textMuted }]}>
          {copy.title}
        </Text>
        <Text variant="label" numberOfLines={2} style={scriptTextStyle(lang, 13)}>
          {copy.hint}
        </Text>
      </View>
      <Ionicons name={action.done ? 'checkmark' : 'chevron-forward'} size={20} color={t.colors.textFaint} />
    </Pressable>
  );
}

export function StartHereCard({ state, onDismiss }: { state: StartHereState; onDismiss: () => void }) {
  const t = useTheme();
  const d = useDesign();
  const T = useT();
  const lang = useLanguage();
  if (!state.visible) return null;
  const counts = { done: state.doneCount, total: state.actions.length };
  return (
    <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
      <View
        style={{ backgroundColor: d.surface.raised, borderRadius: 20, paddingTop: spacing.lg, paddingBottom: spacing.sm, paddingLeft: 20, paddingRight: spacing.sm, overflow: 'hidden' }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', paddingBottom: spacing.xs }}>
          <View style={{ flex: 1, paddingTop: 2 }}>
            <Text variant="kicker" style={[{ color: d.primaryText, letterSpacing: 0.8 }, scriptTextStyle(lang, 12)]}>
              {T('startHere.kicker', counts)}
            </Text>
            <Text variant="heading" accessibilityRole="header" style={[{ marginTop: 4, fontSize: 20, textTransform: 'none', letterSpacing: 0 }, scriptTextStyle(lang, 20)]}>
              {T('startHere.title')}
            </Text>
          </View>
          <Pressable
            onPress={onDismiss}
            accessibilityRole="button"
            accessibilityLabel={T('startHere.dismissA11y')}
            testID="start-here-dismiss"
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <Ionicons name="close" size={20} color={t.colors.textMuted} />
          </Pressable>
        </View>
        <View style={{ paddingRight: spacing.md }}>
          {state.actions.slice(0, 3).map((a, i) => (
            <ActionRow
              key={a.id}
              action={a}
              first={i === 0}
              onPress={() => {
                logStartHereActionTapped(a.id);
                router.push(a.route);
              }}
            />
          ))}
        </View>
      </View>
    </View>
  );
}
