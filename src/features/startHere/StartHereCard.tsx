// "Start here" card for the Clips tab: three clear first actions based on the player's main game.
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Card, Kicker, Text } from '../../components/ui';
import { spacing, useDesign, useTheme } from '../../theme';
import { logStartHereActionTapped } from '../telemetry';
import { startHereA11y, type StartHereAction, type StartHereState } from './logic';

function ActionRow({ action, onPress }: { action: StartHereAction; onPress: () => void }) {
  const t = useTheme();
  const d = useDesign();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${action.title}${action.done ? ', done' : ''}`}
      accessibilityHint={action.hint}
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
        <Text variant="strong" numberOfLines={2} style={action.done ? { textDecorationLine: 'line-through', color: t.colors.textMuted } : undefined}>
          {action.title}
        </Text>
        <Text variant="caption" numberOfLines={2}>
          {action.hint}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
    </Pressable>
  );
}

export function StartHereCard({ state, onDismiss }: { state: StartHereState; onDismiss: () => void }) {
  const t = useTheme();
  if (!state.visible) return null;
  return (
    <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
      <Card accessibilityLabel={startHereA11y(state)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Kicker>{`Start here · ${state.doneCount}/${state.actions.length}`}</Kicker>
            <Text variant="heading" accessibilityRole="header">
              Get your first squad going
            </Text>
          </View>
          <Pressable
            onPress={onDismiss}
            accessibilityRole="button"
            accessibilityLabel="Hide the start here card"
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
