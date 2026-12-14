// Building blocks of the notification settings screen: a switch row and an hour/minute stepper.
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { GlyphTile, Text, type IconName } from '../../components/ui';
import { spacing, useDesign, useTheme } from '../../theme';
import { formatClock, parseClock } from './prefs';

/** A pressable row with a title, an optional hint and a native switch. The whole row toggles. */
export function SwitchRow({
  title,
  subtitle,
  value,
  onValueChange,
  disabled,
  icon,
  divider = true,
  testID,
}: {
  title: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  icon?: IconName;
  divider?: boolean;
  testID?: string;
}) {
  const t = useTheme();
  const d = useDesign();
  return (
    <Pressable
      testID={testID}
      onPress={() => onValueChange(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      accessibilityState={{ checked: value, disabled: !!disabled }}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: d.surface.high }, disabled && { opacity: 0.5 }]}
    >
      {icon ? <GlyphTile icon={icon} active={value} /> : null}
      <View style={s.body}>
        <Text variant="strong" numberOfLines={2}>{title}</Text>
        {subtitle ? <Text variant="label" numberOfLines={3}>{subtitle}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: d.track, true: t.colors.primary }}
        thumbColor={t.colors.onPrimary}
        ios_backgroundColor={d.track}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      {divider ? <View style={[s.divider, { left: icon ? 40 + spacing.md : 0, backgroundColor: d.hairline }]} /> : null}
    </Pressable>
  );
}

function Stepper({ value, pad, label, onUp, onDown }: { value: number; pad: number; label: string; onUp: () => void; onDown: () => void }) {
  const t = useTheme();
  const d = useDesign();
  return (
    <View style={s.stepper}>
      <Pressable onPress={onUp} hitSlop={4} accessibilityRole="button" accessibilityLabel={`Increase ${label}`} style={s.stepBtn}>
        <Ionicons name="chevron-up" size={20} color={d.primaryText} />
      </Pressable>
      <Text accessibilityLabel={`${label} ${value}`} style={{ fontFamily: t.fonts.heading, fontSize: 24, minWidth: 40, textAlign: 'center' }}>
        {String(value).padStart(pad, '0')}
      </Text>
      <Pressable onPress={onDown} hitSlop={4} accessibilityRole="button" accessibilityLabel={`Decrease ${label}`} style={s.stepBtn}>
        <Ionicons name="chevron-down" size={20} color={d.primaryText} />
      </Pressable>
    </View>
  );
}

export const MINUTE_STEP = 5;

/** Hour + minute (24h) picker from plain buttons: no native date picker dependency. */
export function TimeStepper({ label, value, onChange }: { label: string; value: string; onChange: (next: string) => void }) {
  const total = parseClock(value) ?? 0;
  const hour = Math.floor(total / 60);
  const minute = total % 60;
  const setHour = (h: number) => onChange(formatClock(((h + 24) % 24) * 60 + minute));
  const setMinute = (m: number) => onChange(formatClock(hour * 60 + ((m + 60) % 60)));
  return (
    <View style={s.timeRow} accessibilityLabel={`${label} ${value}`}>
      <Text variant="strong" style={{ flex: 1 }}>{label}</Text>
      <Stepper value={hour} pad={2} label={`${label} hour`} onUp={() => setHour(hour + 1)} onDown={() => setHour(hour - 1)} />
      <Text variant="heading" style={{ marginHorizontal: spacing.xs }}>:</Text>
      <Stepper
        value={minute}
        pad={2}
        label={`${label} minute`}
        onUp={() => setMinute(Math.floor(minute / MINUTE_STEP) * MINUTE_STEP + MINUTE_STEP)}
        onDown={() => setMinute((Math.ceil(minute / MINUTE_STEP) - 1) * MINUTE_STEP)}
      />
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.md },
  body: { flex: 1, gap: 2 },
  divider: { position: 'absolute', right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
  timeRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm },
  stepper: { alignItems: 'center' },
  stepBtn: { width: 48, height: 40, alignItems: 'center', justifyContent: 'center' },
});
