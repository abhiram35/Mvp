// "Send to" sheet for a clip, like sharing a reel: pick people you chat with or friends, add a
// note, send. Each person gets the clip in your DM with them (share_clip, 0039). Sharing
// outside Vinq and copying the link stay one tap away at the bottom.
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar, Button, IconButton, Text } from '../../components/ui';
import { passesOnDeviceCheck } from '../chat/e2ee/blocked';
import { sendDmText } from '../chat/e2ee/send';
import { useConversationList } from '../chat/useConversationList';
import { useFriends } from '../friends/hooks';
import { errorMessage } from '../../lib/supabase';
import { useUserId } from '../../providers/AuthProvider';
import { fontSize, spacing, useDesign, useTheme } from '../../theme';
import { shareClip } from './api';
import {
  buildShareTargets,
  MAX_SHARE_NOTE,
  MAX_SHARE_RECIPIENTS,
  sendClipToPlayers,
  shareSummary,
  toggleRecipient,
  type ShareTarget,
} from './share';
import type { ToastMessage } from './Toast';
import type { Clip } from './types';

const COLUMNS = 4;

function TargetCell({ target, selected, onPress }: { target: ShareTarget; selected: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={target.username ? `${target.name}, @${target.username}` : target.name}
      style={({ pressed }) => [s.cell, pressed && { opacity: 0.7 }]}
    >
      <View>
        <Avatar uri={target.avatar_url} name={target.name} size={60} />
        {selected ? (
          <View style={[s.check, { backgroundColor: t.colors.primary, borderColor: t.colors.bg }]}>
            <Ionicons name="checkmark" size={14} color={t.colors.onPrimary} />
          </View>
        ) : null}
      </View>
      <Text variant="caption" numberOfLines={2} style={[s.cellName, { color: selected ? t.colors.text : t.colors.textMuted }]}>
        {target.name}
      </Text>
    </Pressable>
  );
}

function SheetBody({ clip, onClose, toast }: { clip: Clip; onClose: () => void; toast: (m: ToastMessage) => void }) {
  const t = useTheme();
  const d = useDesign();
  const insets = useSafeAreaInsets();
  const myId = useUserId();
  const { conversations, loading: dmsLoading, load: loadDms } = useConversationList();
  useEffect(() => {
    void loadDms('initial');
  }, [loadDms]);
  const { friends, loading: friendsLoading } = useFriends();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  // Shown inside the sheet (a toast would be hidden behind it while it's open).
  const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);

  const targets = useMemo(
    () => buildShareTargets(conversations, friends.map((f) => f.profile), query, [myId]),
    [conversations, friends, query, myId],
  );
  // Names of everyone ever shown (selected people stay named while the search filters them out).
  const all = useMemo(() => buildShareTargets(conversations, friends.map((f) => f.profile), '', [myId]), [conversations, friends, myId]);
  const nameOf = (id: string) => all.find((x) => x.id === id)?.name ?? 'Player';
  const loading = (dmsLoading || friendsLoading) && all.length === 0;

  const send = async () => {
    if (sending || selected.length === 0) return;
    setSending(true);
    try {
      const text = note.trim();
      // The note travels as its own DM message, end-to-end encrypted where possible, so it's
      // checked on the phone first (the server can't read encrypted text).
      if (text && !(await passesOnDeviceCheck(text))) {
        setNotice({ text: "This note has words that aren't allowed on Vinq.", tone: 'error' });
        return;
      }
      const results = await sendClipToPlayers(clip.id, selected, '');
      if (text && myId) {
        await Promise.all(
          results
            .filter((r) => r.ok && r.conversation_id)
            .map((r) => sendDmText(r.conversation_id as string, myId, r.recipient_id, text).catch(() => undefined)),
        );
      }
      const summary = shareSummary(results, nameOf);
      if (results.every((r) => r.ok)) {
        toast({ text: summary.text, tone: 'ok', icon: 'paper-plane' });
        onClose();
        return;
      }
      // Keep the sheet open on the people it didn't reach, with the reason.
      setSelected(results.filter((r) => !r.ok).map((r) => r.recipient_id));
      setNotice({ text: summary.text, tone: 'error' });
    } catch (e) {
      setNotice({ text: `Couldn't send: ${errorMessage(e)}`, tone: 'error' });
    } finally {
      setSending(false);
    }
  };

  const more = async () => {
    try {
      await shareClip(clip);
    } catch {
      setNotice({ text: "Couldn't open the share sheet.", tone: 'error' });
    }
  };

  const copy = async () => {
    let ok = false;
    try {
      ok = await Clipboard.setStringAsync(clip.url);
    } catch {
      ok = false;
    }
    setNotice(ok ? { text: 'Link copied', tone: 'ok' } : { text: "Couldn't copy the link.", tone: 'error' });
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={s.handle}>
        <View style={[s.grabber, { backgroundColor: t.colors.border }]} />
      </View>
      <View style={s.header}>
        <Text variant="heading" accessibilityRole="header" style={{ flex: 1 }}>
          Send to
        </Text>
        <IconButton icon="close" accessibilityLabel="Close" onPress={onClose} />
      </View>
      <View style={[s.search, { backgroundColor: d.surface.raised, borderRadius: d.radius.control }]}>
        <Ionicons name="search" size={18} color={t.colors.textMuted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search friends and chats"
          placeholderTextColor={t.colors.textFaint}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          style={[s.input, { color: t.colors.text, fontFamily: t.fonts.body }]}
          accessibilityLabel="Search friends and chats"
        />
      </View>

      <FlatList
        data={targets}
        keyExtractor={(x) => x.id}
        numColumns={COLUMNS}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.grid}
        style={{ flex: 1 }}
        renderItem={({ item }) => (
          <TargetCell target={item} selected={selected.includes(item.id)} onPress={() => setSelected((sel) => toggleRecipient(sel, item.id))} />
        )}
        ListEmptyComponent={
          <Text muted style={s.empty}>
            {loading
              ? 'Loading…'
              : query.trim()
                ? 'No one by that name in your friends or chats.'
                : 'Add friends or start a chat to send clips to people.'}
          </Text>
        }
      />

      <View style={[s.footer, { borderTopColor: t.colors.border, paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
        {notice ? (
          <Text variant="caption" style={{ textAlign: 'center', color: notice.tone === 'error' ? t.colors.danger : t.colors.textMuted }} accessibilityLiveRegion="polite">
            {notice.text}
          </Text>
        ) : null}
        {selected.length > 0 ? (
          <>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Write a message…"
              placeholderTextColor={t.colors.textFaint}
              maxLength={MAX_SHARE_NOTE}
              multiline
              style={[s.note, { color: t.colors.text, fontFamily: t.fonts.body, backgroundColor: d.surface.raised, borderRadius: d.radius.control }]}
              accessibilityLabel="Message to send with the clip"
            />
            <Button
              title={selected.length === 1 ? `Send to ${nameOf(selected[0])}` : `Send separately (${selected.length})`}
              icon="paper-plane"
              onPress={() => void send()}
              loading={sending}
            />
            {selected.length >= MAX_SHARE_RECIPIENTS ? (
              <Text variant="caption" muted style={{ textAlign: 'center' }}>
                Up to {MAX_SHARE_RECIPIENTS} people at once.
              </Text>
            ) : null}
          </>
        ) : (
          <View style={s.outside}>
            <Pressable onPress={() => void copy()} accessibilityRole="button" style={s.outsideBtn}>
              <View style={[s.outsideIcon, { backgroundColor: d.surface.raised }]}>
                <Ionicons name="link" size={22} color={t.colors.text} />
              </View>
              <Text variant="caption">Copy link</Text>
            </Pressable>
            <Pressable onPress={() => void more()} accessibilityRole="button" style={s.outsideBtn}>
              <View style={[s.outsideIcon, { backgroundColor: d.surface.raised }]}>
                <Ionicons name="share-social-outline" size={22} color={t.colors.text} />
              </View>
              <Text variant="caption">More apps</Text>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}

/** The sheet. Mount it once per screen; pass the clip to open it, null to close. */
export function ShareClipSheet({ clip, onClose, toast }: { clip: Clip | null; onClose: () => void; toast: (m: ToastMessage) => void }) {
  const t = useTheme();
  const d = useDesign();
  const { height } = useWindowDimensions();
  return (
    <Modal visible={!!clip} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={s.backdropWrap}>
        <Pressable style={[StyleSheet.absoluteFill, s.backdrop]} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.kav} pointerEvents="box-none">
          <View
            style={[s.sheet, { height: Math.round(height * 0.78), backgroundColor: t.colors.bg, borderTopLeftRadius: d.radius.sheet, borderTopRightRadius: d.radius.sheet }]}
            accessibilityViewIsModal
          >
            {clip ? <SheetBody clip={clip} onClose={onClose} toast={toast} /> : null}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdropWrap: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.5)' },
  kav: { justifyContent: 'flex-end' },
  sheet: { overflow: 'hidden' },
  handle: { alignItems: 'center', paddingTop: spacing.sm },
  grabber: { width: 36, height: 4, borderRadius: 2 },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: spacing.lg, paddingRight: spacing.sm, paddingTop: spacing.xs },
  search: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.sm, paddingHorizontal: spacing.md },
  input: { flex: 1, fontSize: fontSize.md, paddingVertical: spacing.sm },
  grid: { paddingHorizontal: spacing.sm, paddingBottom: spacing.md },
  cell: { width: `${100 / COLUMNS}%`, alignItems: 'center', paddingVertical: spacing.sm, paddingHorizontal: 2, gap: spacing.xs },
  cellName: { textAlign: 'center' },
  check: { position: 'absolute', right: -2, bottom: -2, width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  empty: { padding: spacing.lg, textAlign: 'center' },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.sm },
  note: { fontSize: fontSize.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, maxHeight: 96 },
  outside: { flexDirection: 'row', gap: spacing.xl, justifyContent: 'center' },
  outsideBtn: { alignItems: 'center', gap: spacing.xs, minWidth: 72 },
  outsideIcon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
});
