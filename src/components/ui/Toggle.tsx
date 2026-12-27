import { Switch, type SwitchProps } from 'react-native';
import { useTheme } from '../../theme';

/** The on / off switch: a white knob on every theme (visible on and off), the primary colour when on. */
export function Toggle(props: SwitchProps) {
  const t = useTheme();
  // react-native-web colours the knob of a switched-on toggle with its own prop.
  const web = { activeThumbColor: '#FFFFFF' } as object;
  return (
    <Switch
      trackColor={{ false: t.colors.border, true: t.colors.primary }}
      thumbColor="#FFFFFF"
      ios_backgroundColor={t.colors.border}
      {...web}
      {...props}
    />
  );
}
