// "Start here" card for the Clips tab: three clear first actions based on the player's main game.
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Card, Kicker, Text } from '../../components/ui';
import { scriptTextStyle, useLanguage, useT } from '../../lib/i18n';
import { spacing, useDesign, useTheme } from '../../theme';
import { logStartHereActionTapped } from '../telemetry';
import { startHereCopy, type StartHereAction, type StartHereState } from './logic';

function ActionRow({ action, onPress }: { action: StartHereAction; onPress: () => void }) {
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
        minHeight: 56,
        paddingVertical: spacing.sm,
        backgroundColor: pressed ? d.surface.high : 'transparent',
      })}
    >
      <View
        style={{
          width: 40,
          height: 40,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: t.shape.round ? 20 : t.radius.sm,
          backgroundColor: action.done ? d.selected.bg : d.primaryTint,
        }}
      >
        <Ionicons name={action.done ? 'checkmark' : action.icon} size={20} color={action.done ? d.selected.fg : d.primaryText} />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="strong" numberOfLines={2} style={[scriptTextStyle(lang, 16), action.done && { textDecorationLine: 'line-through', color: t.colors.textMuted }]}>
          {copy.title}
        </Text>
        <Text variant="caption" numberOfLines={3} style={scriptTextStyle(lang, 12)}>
          {copy.hint}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
    </Pressable>
  );
}

export function StartHereCard({ state, onDismiss }: { state: StartHereState; onDismiss: () => void }) {
  const t = useTheme();
  const T = useT();
  const lang = useLanguage();
  if (!state.visible) return null;
  const counts = { done: state.doneCount, total: state.actions.length };
  return (
    <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
      <Card accessibilityLabel={T('startHere.progressA11y', counts)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Kicker>{T('startHere.kicker', counts)}</Kicker>
            <Text variant="heading" accessibilityRole="header" style={scriptTextStyle(lang, 20)}>
              {T('startHere.title')}
            </Text>
          </View>
          <Pressable
            onPress={onDismiss}
            accessibilityRole="button"
            accessibilityLabel={T('startHere.dismissA11y')}
            hitSlop={4}
            testID="start-here-dismiss"
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <Ionicons name="close" size={20} color={t.colors.textMuted} />
          </Pressable>
        </View>
        {state.actions.map((a) => (
          <ActionRow
            key={a.id}
            action={a}
            onPress={() => {
              logStartHereActionTapped(a.id);
              router.push(a.route);
            }}
          />
        ))}
      </Card>
    </View>
  );
}
