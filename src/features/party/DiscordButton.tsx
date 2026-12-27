// "Open in Discord" action + the leader's invite-link editor. Links open only when they are a
// validated https Discord invite (see discord.ts).
import { useState } from 'react';
import { View } from 'react-native';
import { Alert } from '../../lib/dialog';
import { Button, Text, TextField } from '../../components/ui';
import { t as translate, useT } from '../../lib/i18n';
import { safeOpenUrl } from '../../lib/links';
import { spacing, useTheme } from '../../theme';
import { DISCORD_LINK_MAX, isOpenableDiscordUrl, validateDiscordInvite } from './discord';

/** Opens a Discord invite; tells the player when it can't be opened. */
export async function openDiscordInvite(url: string | null | undefined): Promise<void> {
  if (!isOpenableDiscordUrl(url)) {
    Alert.alert(translate('party.discord.cantOpenTitle'), translate('party.discord.cantOpenBody'));
    return;
  }
  if (!(await safeOpenUrl(url, { hosts: ['discord.gg', 'discord.com'] }))) {
    Alert.alert(translate('party.discord.failTitle'), translate('party.discord.failBody'));
  }
}

export function OpenInDiscordButton({
  url,
  label,
  size = 'md',
  variant = 'secondary',
  subject,
}: {
  url: string | null | undefined;
  label?: string;
  size?: 'sm' | 'md';
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost';
  /** Who / what the link is for, for the screen-reader label ("Open Ava's Discord"). */
  subject?: string;
}) {
  const T = useT();
  if (!isOpenableDiscordUrl(url)) return null;
  const text = label ?? T('party.discord.openAs');
  return (
    <Button
      title={text}
      icon="logo-discord"
      variant={variant}
      size={size}
      onPress={() => void openDiscordInvite(url)}
      accessibilityLabel={subject ? T('party.discord.opensSubjectA11y', { label: text, subject }) : T('party.discord.opensA11y', { label: text })}
    />
  );
}

/**
 * Leader / owner editor: paste an invite, validate, save. `onSave` gets the canonical link, or
 * null to clear it, and may throw (the message is shown under the field).
 */
export function DiscordLinkEditor({
  current,
  onSave,
  helper,
}: {
  current: string | null | undefined;
  onSave: (url: string | null) => Promise<void>;
  helper?: string;
}) {
  const T = useT();
  const th = useTheme();
  const [value, setValue] = useState(current ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const save = async () => {
    const trimmed = value.trim();
    let next: string | null = null;
    if (trimmed) {
      const check = validateDiscordInvite(trimmed);
      if (!check.ok) {
        setError(check.error);
        return;
      }
      next = check.url;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave(next);
      setValue(next ?? '');
      setSaved(true);
    } catch (e) {
      setError((e as { message?: string })?.message || T('party.discord.saveFail'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <TextField
        label={T('party.discord.fieldLabel')}
        value={value}
        onChangeText={(v) => {
          setValue(v);
          setError(null);
          setSaved(false);
        }}
        placeholder="https://discord.gg/yourcode"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        maxLength={DISCORD_LINK_MAX}
        error={error}
        hint={helper ?? T('party.discord.helper', { squad: th.words.squad })}
        accessibilityLabel={T('party.discord.fieldLabel')}
        accessibilityHint={T('party.discord.fieldHint')}
      />
      <Button title={busy ? T('party.discord.saving') : value.trim() ? T('party.discord.save') : T('party.discord.clear')} variant="secondary" size="sm" onPress={() => void save()} loading={busy} />
      {saved ? (
        <Text variant="caption" accessibilityLiveRegion="polite" style={{ marginTop: spacing.xs }}>
          {T('party.discord.saved')}
        </Text>
      ) : null}
    </View>
  );
}
