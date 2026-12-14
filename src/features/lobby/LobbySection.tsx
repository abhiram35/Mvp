// Lobby section of the Play hub (docs/CLIPS_AND_PARTY.md): live ticker, incoming party invites,
// your party (5 slots, ready, Discord) and the "Play now" hero that opens the duo finder.
// The player bar and the section switch live in src/app/(tabs)/play.tsx.
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { AngledEdge, Button, Card, displayLineHeight, GradientFill, Kicker, PanelFrame, SectionHeader, Text } from '../../components/ui';
import { scriptTextStyle, useLanguage, useT } from '../../lib/i18n';
import { useNow } from '../../lib/hooks';
import { useUserId } from '../../providers/AuthProvider';
import { makeStyles, spacing, useDesign, useTheme } from '../../theme';
import { useReducedMotion } from '../duo/motion';
import { useFriends } from '../friends/hooks';
import { gameArtUrl, isSquadable } from '../games/art';
import { useGames } from '../games/useGames';
import { cancelPartyInvite, inviteToParty, leaveParty, removePartyMember, respondPartyInvite, setPartyReady, setPartyVoiceLink, type PartyState } from '../party/api';
import { DiscordLinkEditor, OpenInDiscordButton } from '../party/DiscordButton';
import {
  activeIncomingInvites,
  buildSlots,
  canInvite as canInviteFn,
  invitableFriends,
  isLeader,
  isReady,
  memberCount,
  partyErrorMessage,
  partyHeadcount,
  withoutExpiredInvites,
} from '../party/logic';
import { PARTY_SIZE, type PartySlot } from '../party/types';
import { fetchMyGameIds } from '../squad/api';
import { useLoader } from '../scrims/api';
import { logPartyCreated } from '../telemetry';
import { fetchTickerData } from './api';
import { InviteBanner, InviteSheet, LiveTicker, PartySlots } from './components';
import { buildTicker, pickMainGame } from './logic';

const openProfile = (id: string) => router.push({ pathname: '/user/[id]', params: { id } });

export function LobbySection({
  partyState,
  me,
  onOpenDuo,
}: {
  partyState: PartyState;
  /** The signed-in player, for the "you" slot. */
  me: { id: string; username: string; display_name: string; avatar_url: string | null };
  /** "Play now": switch the hub to the Duo section. */
  onOpenDuo: () => void;
}) {
  const t = useTheme();
  const d = useDesign();
  const s = useStyles();
  const T = useT();
  const lang = useLanguage();
  const reduced = useReducedMotion();
  const myId = useUserId();
  const now = useNow(30_000);
  const { byId } = useGames();
  const { incoming, patch } = partyState;
  const { friends, loading: friendsLoading } = useFriends();
  const myGames = useLoader(() => (myId ? fetchMyGameIds(myId) : Promise.resolve<string[]>([])), `games:${myId}`);
  const ticker = useLoader(() => (myId ? fetchTickerData(myId) : Promise.resolve(null)), `ticker:${myId}`);

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.allSettled([partyState.reload(), ticker.reload(), myGames.reload()]);
    setRefreshing(false);
  }, [partyState, ticker, myGames]);

  // Expired invites free their slot as soon as they expire (not only on the next reload).
  const party = useMemo(() => withoutExpiredInvites(partyState.party, now), [partyState.party, now]);
  const slots = useMemo(() => buildSlots(party, me), [party, me]);
  const leader = isLeader(party, myId);
  const canInvite = canInviteFn(party, myId) && !partyState.unavailable;
  const inParty = !!party && party.members.length > 0;
  const ready = isReady(party, myId);
  const invites = useMemo(() => activeIncomingInvites(incoming, party?.party_id ?? null, now), [incoming, party, now]);
  // The sheet lists every friend not in the party; ones with a live invite show "Invited".
  const memberOnly = useMemo(() => (party ? { ...party, invites: [] } : null), [party]);
  const friendChoices = useMemo(() => invitableFriends(friends.map((f) => f.profile), memberOnly, myId), [friends, memberOnly, myId]);
  const invitedIds = useMemo(() => new Set((party?.invites ?? []).map((i) => i.to_id)), [party]);

  const mainGame = pickMainGame(myGames.data ?? [], byId, isSquadable);
  const art = gameArtUrl(mainGame);
  const tickerItems = useMemo(
    () => (ticker.data ? buildTicker({ ...ticker.data, gameName: (id) => byId(id)?.name }, now) : []),
    [ticker.data, byId, now],
  );

  // ── Party actions ─────────────────────────────────────────────────────────
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [editingDiscord, setEditingDiscord] = useState(false);

  const run = useCallback(
    async (key: string, fn: () => Promise<unknown>, failTitle: string) => {
      setBusy(key);
      try {
        await fn();
        await partyState.reload();
      } catch (e) {
        Alert.alert(failTitle, partyErrorMessage(e));
      } finally {
        setBusy(null);
      }
    },
    [partyState],
  );

  const toggleReady = () => {
    const next = !ready;
    // Optimistic: flip my flag straight away; reload() replaces it with the server's state.
    patch((p) => (p ? { ...p, members: p.members.map((m) => (m.profile_id === myId ? { ...m, ready: next } : m)) } : p));
    void run('ready', () => setPartyReady(next), T('party.fail.ready'));
  };

  const confirmLeave = () =>
    Alert.alert(T('party.leaveTitle'), leader && (party?.members.length ?? 0) > 1 ? T('party.leaveLeaderBody') : undefined, [
      { text: T('common.cancel'), style: 'cancel' },
      { text: T('party.leave'), style: 'destructive', onPress: () => void run('leave', leaveParty, T('party.fail.leave')) },
    ]);

  const onPressSlot = (slot: PartySlot) => {
    if (slot.kind === 'empty') {
      if (partyState.unavailable) return;
      if (!leader) {
        Alert.alert(T('party.onlyLeaderTitle'), T('party.onlyLeaderBody'));
        return;
      }
      if (!canInvite) return;
      setSheetOpen(true);
      return;
    }
    if (slot.kind === 'invited') {
      const name = slot.invite.display_name;
      Alert.alert(name, T('party.invitedWaiting'), [
        { text: T('common.close'), style: 'cancel' },
        { text: T('party.viewProfile'), onPress: () => openProfile(slot.invite.to_id) },
        ...(leader
          ? [{ text: T('party.cancelInvite'), style: 'destructive' as const, onPress: () => void run(`cancel:${slot.invite.id}`, () => cancelPartyInvite(slot.invite.id), T('party.fail.cancel')) }]
          : []),
      ]);
      return;
    }
    if (slot.me) {
      router.navigate('/profile');
      return;
    }
    const id = slot.member.profile_id;
    const name = slot.member.display_name;
    if (!leader) {
      openProfile(id);
      return;
    }
    Alert.alert(name, slot.member.ready ? T('party.ready') : T('party.inParty'), [
      { text: T('common.close'), style: 'cancel' },
      { text: T('party.viewProfile'), onPress: () => openProfile(id) },
      {
        text: T('party.remove'),
        style: 'destructive',
        onPress: () => void run(`remove:${id}`, () => removePartyMember(id), T('party.fail.remove', { name })),
      },
    ]);
  };

  const respond = (inviteId: string, accept: boolean) => {
    const go = () => void run(`${accept ? 'join' : 'decline'}:${inviteId}`, () => respondPartyInvite(inviteId, accept), accept ? T('party.fail.join') : T('party.fail.decline'));
    if (accept && inParty && (party?.members.length ?? 0) > 1) {
      Alert.alert(T('party.switchTitle'), T('party.switchBody'), [
        { text: T('common.cancel'), style: 'cancel' },
        { text: T('party.join'), onPress: go },
      ]);
    } else go();
  };

  const onInvite = async (friend: { id: string }) => {
    const creating = !inParty; // inviting while solo creates my party
    try {
      await inviteToParty(friend.id);
      if (creating) logPartyCreated();
    } catch (e) {
      throw new Error(partyErrorMessage(e));
    }
    void partyState.reload();
  };

  // ── Render ────────────────────────────────────────────────────────────────
  const n = memberCount(party);
  const partyNote = partyState.unavailable
    ? partyState.error
    : partyState.error && !partyState.loading
      ? partyState.error
      : !inParty
        ? T('lobby.partyNoteSolo', { max: PARTY_SIZE })
        : !leader
          ? T('lobby.partyNoteMember')
          : null;
  const heroTitleSize = d.lang.header === 'ink' ? 34 : 44;
  const heroKicker = mainGame
    ? partyHeadcount(party) > 1
      ? T('lobby.heroKickerParty', { game: mainGame.name })
      : T('lobby.heroKickerSolo', { game: mainGame.name })
    : T('lobby.heroKickerNoGame');

  return (
    <>
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={t.colors.primary}
            colors={[t.colors.primary]}
            progressBackgroundColor={t.colors.surface}
          />
        }
      >
        {tickerItems.length > 0 ? (
          <View style={s.tickerWrap}>
            <LiveTicker items={tickerItems} reduced={reduced} />
          </View>
        ) : null}

        <View style={s.padded}>
          {/* Incoming party invites */}
          {invites.length > 0 ? (
            <View style={{ marginTop: spacing.lg }}>
              {invites.map((inv) => (
                <InviteBanner
                  key={inv.id}
                  invite={inv}
                  now={now}
                  busy={busy === `join:${inv.id}` ? 'join' : busy === `decline:${inv.id}` ? 'decline' : null}
                  onJoin={() => respond(inv.id, true)}
                  onDecline={() => respond(inv.id, false)}
                />
              ))}
            </View>
          ) : null}

          {/* Your squad */}
          <SectionHeader index={1} kicker={T('lobby.partyKicker')} title={T('lobby.partyTitle', { squad: t.words.squad, n, max: PARTY_SIZE })} />
          <PartySlots slots={slots} reduced={reduced} canInvite={canInvite} onPressSlot={onPressSlot} />
          {partyNote ? (
            <Text variant="caption" style={[s.partyNote, scriptTextStyle(lang, 12)]}>
              {partyNote}
            </Text>
          ) : null}
          {partyState.error && !partyState.unavailable ? (
            <Button title={T('common.tryAgain')} size="sm" variant="ghost" icon="refresh" onPress={() => void partyState.reload()} style={{ alignSelf: 'flex-start' }} />
          ) : null}
          {inParty ? (
            <View style={s.partyActions}>
              <Button
                title={ready ? T('party.ready') : T('party.readyUp')}
                icon={ready ? 'checkmark-circle' : 'radio-button-off'}
                variant={ready ? 'secondary' : 'primary'}
                onPress={toggleReady}
                loading={busy === 'ready'}
                disabled={!!busy && busy !== 'ready'}
                accessibilityLabel={ready ? T('party.readyOnA11y') : T('party.readyOffA11y')}
                style={{ flex: 1 }}
              />
              {leader && canInvite ? <Button title={T('party.invite')} icon="person-add-outline" variant="secondary" onPress={() => setSheetOpen(true)} style={{ flex: 1 }} /> : null}
              <Button title={T('party.leave')} variant="ghost" icon="exit-outline" onPress={confirmLeave} loading={busy === 'leave'} disabled={!!busy && busy !== 'leave'} />
            </View>
          ) : null}
          {inParty && party ? (
            <View style={s.discord}>
              <OpenInDiscordButton url={party.voice_link} label={T('party.discordOpen')} subject={T('party.discordSubject')} />
              {leader && !partyState.unavailable ? (
                editingDiscord ? (
                  <DiscordLinkEditor
                    current={party.voice_link}
                    onSave={async (url) => {
                      await setPartyVoiceLink(party.party_id, url);
                      await partyState.reload();
                    }}
                  />
                ) : (
                  <Button
                    title={party.voice_link ? T('party.discordChange') : T('party.discordAdd')}
                    icon="logo-discord"
                    variant="ghost"
                    size="sm"
                    onPress={() => setEditingDiscord(true)}
                    style={{ alignSelf: 'flex-start' }}
                  />
                )
              ) : !party.voice_link ? (
                <Text variant="caption" style={[s.partyNote, scriptTextStyle(lang, 12)]}>
                  {T('party.discordLeaderCanAdd')}
                </Text>
              ) : null}
            </View>
          ) : null}

          {/* Find a duo */}
          <SectionHeader index={2} kicker={mainGame ? mainGame.name : T('lobby.playKickerDefault')} title={T('lobby.playTitle')} />
          <Card variant="hero" onPress={onOpenDuo} accessibilityLabel={T('lobby.heroA11y')} style={s.hero} padded={false}>
            {art ? <Image source={{ uri: art }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} accessibilityIgnoresInvertColors /> : null}
            {/* Wash the art with the hero gradient so onPanel text keeps its contrast. */}
            <GradientFill from={d.hero.from} to={d.hero.to} direction="vertical" fromOpacity={art ? 0.55 : 1} toOpacity={art ? 0.96 : 1} style={StyleSheet.absoluteFill} />
            <View style={[s.heroBody, { paddingBottom: spacing.lg + d.lang.heroAngle }]}>
              <Kicker tone="onPanel">{heroKicker}</Kicker>
              <Text
                style={{
                  fontFamily: t.fonts.display,
                  fontSize: heroTitleSize,
                  lineHeight: displayLineHeight(t, heroTitleSize),
                  color: t.colors.onPanel,
                  letterSpacing: t.shape.headingUppercase ? Math.min(t.shape.headingLetterSpacing, 1) : t.shape.headingLetterSpacing,
                  textTransform: t.shape.headingUppercase ? 'uppercase' : 'none',
                  marginTop: spacing.xs,
                  ...scriptTextStyle(lang, heroTitleSize),
                }}
              >
                {T('lobby.heroTitle')}
              </Text>
              <Text variant="label" style={{ color: t.colors.onPanel, opacity: 0.9, marginBottom: spacing.md, ...scriptTextStyle(lang, 14) }}>
                {T('lobby.heroSub')}
              </Text>
              <Button title={T('lobby.heroCta')} icon="flash" onPress={onOpenDuo} backdrop={t.colors.panel} style={{ alignSelf: 'flex-start' }} />
            </View>
            {d.lang.heroAngle ? <AngledEdge color={t.colors.bg} /> : <PanelFrame />}
          </Card>
        </View>
      </ScrollView>

      <InviteSheet
        key={sheetOpen ? 'open' : 'closed'}
        visible={sheetOpen}
        friends={friendChoices}
        invitedIds={invitedIds}
        loading={friendsLoading}
        slotsLeft={Math.max(0, PARTY_SIZE - partyHeadcount(party))}
        reduced={reduced}
        onClose={() => setSheetOpen(false)}
        onInvite={onInvite}
      />
    </>
  );
}

const useStyles = makeStyles((t) =>
  StyleSheet.create({
    content: { paddingBottom: spacing.section + spacing.xl },
    padded: { paddingHorizontal: spacing.lg },
    tickerWrap: { marginTop: spacing.sm, paddingHorizontal: t.shape.round ? spacing.lg : 0 },
    partyNote: { marginTop: spacing.sm, color: t.colors.textMuted },
    discord: { marginTop: spacing.md, gap: spacing.sm },
    partyActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, alignItems: 'center' },
    hero: { minHeight: 220, justifyContent: 'flex-end' },
    heroBody: { padding: spacing.lg, paddingTop: spacing.xl },
  }),
);
