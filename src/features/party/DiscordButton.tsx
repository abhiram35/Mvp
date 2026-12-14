// "Open in Discord" action + the leader's invite-link editor. Links open only when they are a
// validated https Discord invite (see discord.ts).
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { Button, Text, TextField } from '../../components/ui';
import { safeOpenUrl } from '../../lib/links';
import { spacing } from '../../theme';
import { DISCORD_LINK_MAX, isOpenableDiscordUrl, validateDiscordInvite } from './discord';

/** Opens a Discord invite; tells the player when it can't be opened. */
export async function openDiscordInvite(url: string | null | undefined): Promise<void> {
  if (!isOpenableDiscordUrl(url)) {
    Alert.alert("Can't open that link", 'Only Discord invite links (https://discord.gg/…) can be opened.');
    return;
  }
  if (!(await safeOpenUrl(url, { hosts: ['discord.gg', 'discord.com'] }))) {
    Alert.alert("Couldn't open Discord", 'Check that you have Discord or a browser installed and try again.');
  }
}

export function OpenInDiscordButton({
  url,
  label = 'Open in Discord',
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
  if (!isOpenableDiscordUrl(url)) return null;
  return (
    <Button
      title={label}
      icon="logo-discord"
      variant={variant}
      size={size}
      onPress={() => void openDiscordInvite(url)}
      accessibilityLabel={subject ? `${label}: ${subject}. Opens Discord.` : `${label}. Opens Discord.`}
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
  helper = 'Your squad gets an Open in Discord button.',
}: {
  current: string | null | undefined;
  onSave: (url: string | null) => Promise<void>;
  helper?: string;
}) {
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
      setError((e as { message?: string })?.message || "Couldn't save the link. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <TextField
        label="Discord invite link"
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
        hint={helper}
        accessibilityLabel="Discord invite link"
        accessibilityHint="Paste a discord.gg or discord.com/invite link"
      />
      <Button title={busy ? 'Saving…' : value.trim() ? 'Save link' : 'Clear link'} variant="secondary" size="sm" onPress={() => void save()} loading={busy} />
      {saved ? (
        <Text variant="caption" accessibilityLiveRegion="polite" style={{ marginTop: spacing.xs }}>
          Saved.
        </Text>
      ) : null}
    </View>
  );
}
