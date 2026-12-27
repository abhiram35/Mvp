import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Alert } from '../lib/dialog';
import { Button, EmptyState, LoadingState, Screen, ScreenHeader, Text } from '../components/ui';
import { readRefusal } from '../features/age/api';
import { ageBandFor, birthYears, isFutureBirth, refusalAction } from '../features/age/logic';
import { PickerField } from '../features/age/PickerField';
import { Checkbox } from '../features/profile/Checkbox';
import { showCommunityGuidelines } from '../features/safety/guidelines';
import { underAge } from '../lib/ageGate';
import { useT } from '../lib/i18n';
import { openPrivacyPolicy, openTerms } from '../lib/legalLinks';
import { errorMessage } from '../lib/supabase';
import { useAuth } from '../providers/AuthProvider';
import { spacing, useDesign, useTheme } from '../theme';

const MONTH_KEYS = [
  'age.month1', 'age.month2', 'age.month3', 'age.month4', 'age.month5', 'age.month6',
  'age.month7', 'age.month8', 'age.month9', 'age.month10', 'age.month11', 'age.month12',
] as const;

/** Required once for every account (the root guard allows nothing else until it is done). */
export default function AgeScreen() {
  const t = useTheme();
  const d = useDesign();
  const T = useT();
  const { completeAgeStep, signOut, session, profile } = useAuth();
  /** 'blocked': an under-13 answer was given on this phone recently. */
  const [device, setDevice] = useState<'checking' | 'open' | 'blocked'>('checking');
  const [month, setMonth] = useState<number | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [terms, setTerms] = useState(false);
  const [errors, setErrors] = useState<{ date?: string; terms?: string; form?: string }>({});
  const [saving, setSaving] = useState(false);

  const months = useMemo(() => MONTH_KEYS.map((key, i) => ({ value: i + 1, label: T(key) })), [T]);
  const years = useMemo(() => birthYears().map((y) => ({ value: y, label: String(y) })), []);

  const uid = session?.user.id;
  const createdAt = session?.user.created_at;
  const hasProfile = !!profile;
  useEffect(() => {
    if (!uid) return;
    let live = true;
    void readRefusal().then((refusal) => {
      if (!live) return;
      const action = refusalAction(refusal, { uid, createdAt, hasProfile });
      if (action === 'delete') underAge.set(true);
      else setDevice(action === 'signOut' ? 'blocked' : 'open');
    });
    return () => {
      live = false;
    };
  }, [uid, createdAt, hasProfile]);

  const save = async (birthYear: number, birthMonth: number) => {
    // Under 13: nothing about their birth date is sent anywhere.
    if (ageBandFor(birthYear, birthMonth) === 'under_13') {
      underAge.set(true);
      return;
    }
    setSaving(true);
    try {
      await completeAgeStep(birthYear, birthMonth); // the root guard moves on
    } catch (e) {
      if (/\bunder_13\b/.test(String((e as { message?: unknown })?.message))) underAge.set(true);
      else setErrors({ form: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  };

  const submit = () => {
    const next: typeof errors = {};
    if (month === null || year === null) next.date = T('age.error.date');
    else if (isFutureBirth(year, month)) next.date = T('age.error.future');
    if (!terms) next.terms = T('age.error.terms');
    setErrors(next);
    if (next.date || next.terms || month === null || year === null) return;
    // Asked of everyone, so it doesn't hint at which answers are accepted.
    Alert.alert(T('age.confirm.title'), T('age.confirm.body', { month: T(MONTH_KEYS[month - 1]!), year }), [
      { text: T('age.confirm.edit'), style: 'cancel' },
      { text: T('age.confirm.yes'), onPress: () => void save(year, month) },
    ]);
  };

  if (device !== 'open') {
    return (
      <Screen edges={['top', 'bottom']}>
        {device === 'checking' ? (
          <LoadingState />
        ) : (
          <EmptyState
            icon="heart-outline"
            title={T('age.under.title')}
            message={T('age.under.blocked')}
            action={<Button title={T('age.signOut')} onPress={() => void signOut()} />}
          />
        )}
      </Screen>
    );
  }

  const link = { color: d.primaryText, fontFamily: t.fonts.bodyBold };
  return (
    <Screen scroll edges={['top', 'bottom']}>
      {/* Existing accounts meet this once after an update: say why, so the app doesn't look broken. */}
      <ScreenHeader title={T(hasProfile ? 'age.existing.title' : 'age.title')} />
      {hasProfile ? <Text style={styles.why}>{T('age.existing.body')}</Text> : null}
      <Text muted style={styles.why}>{T('age.why')}</Text>

      <View style={styles.row}>
        <PickerField label={T('age.birthMonth')} value={month} options={months} onChange={setMonth} testID="age-month" />
        <PickerField label={T('age.birthYear')} value={year} options={years} onChange={setYear} testID="age-year" />
      </View>
      {errors.date ? <Text variant="caption" style={{ color: t.colors.danger, marginBottom: spacing.md }} accessibilityLiveRegion="polite">{errors.date}</Text> : null}

      <Checkbox
        checked={terms}
        onChange={setTerms}
        testID="age-terms-checkbox"
        accessibilityLabel={T('age.termsA11y')}
        error={errors.terms}
        label={
          <Text>
            {T('age.terms.lead')}{' '}
            <Text style={link} onPress={() => void openTerms()} accessibilityRole="link">{T('age.terms.terms')}</Text>{' '}
            {T('age.terms.and')}{' '}
            <Text style={link} onPress={showCommunityGuidelines} accessibilityRole="link">{T('age.terms.guidelines')}</Text>{' '}
            {T('age.terms.read')}{' '}
            <Text style={link} onPress={() => void openPrivacyPolicy()} accessibilityRole="link">{T('age.terms.privacy')}</Text>
          </Text>
        }
      />

      {errors.form ? <Text style={[styles.formError, { color: t.colors.danger }]} accessibilityLiveRegion="polite">{errors.form}</Text> : null}

      <Button title={T('age.continue')} onPress={submit} loading={saving} testID="age-continue" style={{ marginTop: spacing.md }} />
      <Button title={T('age.signOut')} variant="ghost" onPress={() => void signOut()} disabled={saving} style={{ marginTop: spacing.sm }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  why: { marginBottom: spacing.xl },
  row: { flexDirection: 'row', gap: spacing.md },
  formError: { textAlign: 'center', marginTop: spacing.md },
});
