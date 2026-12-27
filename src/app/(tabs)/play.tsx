// PLAY tab (docs/CLIPS_AND_PARTY.md, docs/I18N.md): one tab for everything you do with other
// players. Bare /play shows the card hub (PlayHub); the section param opens one view:
//   /play?section=duo       the duo finder
//   /play?section=lobby     your party: slots, ready, Discord, invites
//   /play?section=compete   Scrims, Cups, Lobbies (LFG), My teams
// (aliases: party, squad, scrims, cups, tournaments, lfg ... see playRoutes.ts). The old tab
// routes (/lobby, /squad, /duo) redirect here; the Scrims / Cups / LFG / Teams boards are still
// their own stack screens.
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, View } from 'react-native';
import { Screen, Text } from '../../components/ui';
import { DuoFinder } from '../../features/duo/DuoFinder';
import { CompeteSection } from '../../features/lobby/CompeteSection';
import { LobbySection } from '../../features/lobby/LobbySection';
import { parsePlayView, type PlayView } from '../../features/lobby/playRoutes';
import { PlayHub } from '../../features/lobby/PlayHub';
import { useParty } from '../../features/party/api';
import { scriptTextStyle, useLanguage, useT } from '../../lib/i18n';
import { useAuth, useUserId } from '../../providers/AuthProvider';
import { spacing, useTheme } from '../../theme';

export default function PlayScreen() {
  const T = useT();
  const t = useTheme();
  const lang = useLanguage();
  const myId = useUserId();
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ section?: string }>();
  const requested = params.section;
  const [view, setView] = useState<PlayView>(() => parsePlayView(requested));
  const [seen, setSeen] = useState(requested);
  // The duo finder covers the screen while a search / result is showing.
  const [immersive, setImmersive] = useState(false);
  const [searching, setSearching] = useState(false);
  // Mounted on first use and kept (hidden) so a running search survives going back to the hub.
  const [duoMounted, setDuoMounted] = useState(() => parsePlayView(requested) === 'duo');
  const cancelDuo = useRef<(() => void) | null>(null);
  const partyState = useParty(myId);

  // A link / redirect to /play?section=… while the tab is already mounted.
  if (requested !== seen) {
    setSeen(requested);
    const next = parsePlayView(requested);
    setView(next);
    if (next === 'duo') setDuoMounted(true);
  }

  const open = useCallback((next: PlayView) => {
    setView(next);
    if (next === 'duo') setDuoMounted(true);
    const param = next === 'hub' ? undefined : next;
    setSeen(param);
    router.setParams({ section: param });
  }, []);

  // Android back inside a section goes to the hub (the duo finder's own overlays take it first).
  useFocusEffect(
    useCallback(() => {
      if (view === 'hub') return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        open('hub');
        return true;
      });
      return () => sub.remove();
    }, [view, open]),
  );

  const me = useMemo(
    () => ({ id: myId ?? '', username: profile?.username ?? '', display_name: profile?.display_name ?? T('common.you'), avatar_url: profile?.avatar_url ?? null }),
    [myId, profile, T],
  );

  const onDuo = view === 'duo';
  const showBack = view !== 'hub' && !(onDuo && immersive);

  return (
    <Screen padded={false} fx={view === 'hub' ? 'rifle' : false}>
      {showBack ? (
        <Pressable
          onPress={() => open('hub')}
          testID="play-back"
          accessibilityRole="button"
          accessibilityLabel={T('play.hub.backA11y')}
          style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: 44, paddingLeft: spacing.md, paddingRight: spacing.lg, marginTop: spacing.xs }}
        >
          <Ionicons name="chevron-back" size={22} color={t.colors.text} />
          <Text variant="strong" style={scriptTextStyle(lang, 16)}>
            {T('play.hub.back')}
          </Text>
        </Pressable>
      ) : null}
      <View style={{ flex: 1 }}>
        {view === 'hub' ? (
          <PlayHub partyState={partyState} duoSearching={searching} onOpenParty={() => open('lobby')} onOpenDuo={() => open('duo')} onCancelDuo={() => cancelDuo.current?.()} />
        ) : null}
        {view === 'lobby' ? <LobbySection partyState={partyState} me={me} onOpenDuo={() => open('duo')} /> : null}
        {view === 'compete' ? <CompeteSection /> : null}
        {duoMounted ? (
          <View
            style={onDuo ? { flex: 1 } : { display: 'none' }}
            importantForAccessibility={onDuo ? 'auto' : 'no-hide-descendants'}
            accessibilityElementsHidden={!onDuo}
          >
            <DuoFinder onImmersiveChange={setImmersive} onSearchingChange={setSearching} cancelRef={cancelDuo} />
          </View>
        ) : null}
      </View>
    </Screen>
  );
}
