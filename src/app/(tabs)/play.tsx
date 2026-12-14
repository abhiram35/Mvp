// PLAY hub (docs/CLIPS_AND_PARTY.md, docs/I18N.md): one tab for everything you do with other
// players. A top switch picks the section; the player bar and a compact party strip stay visible.
//   Lobby    your party, ready up, Discord, "Play now"            /play?section=lobby
//   Duo      the duo finder (default, what the old PLAY tab was)  /play?section=duo
//   Compete  Scrims, Cups, Lobbies (LFG), My teams                /play?section=compete
// The old tab routes (/lobby, /squad, /duo) redirect here; the Scrims / Cups / LFG / Teams boards
// are still their own stack screens, opened from Compete.
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Screen, SegmentedControl, type SegmentOption } from '../../components/ui';
import { DuoFinder } from '../../features/duo/DuoFinder';
import { CompeteSection } from '../../features/lobby/CompeteSection';
import { LobbySection } from '../../features/lobby/LobbySection';
import { PartyBar } from '../../features/lobby/PartyBar';
import { PlayerBar } from '../../features/lobby/PlayerBar';
import { parsePlaySection, type PlaySection } from '../../features/lobby/playRoutes';
import { useParty } from '../../features/party/api';
import { useT } from '../../lib/i18n';
import { useAuth, useUserId } from '../../providers/AuthProvider';
import { spacing } from '../../theme';

export default function PlayScreen() {
  const T = useT();
  const myId = useUserId();
  const { profile } = useAuth();
  const params = useLocalSearchParams<{ section?: string }>();
  const [section, setSection] = useState<PlaySection>(() => parsePlaySection(params.section));
  // The duo finder covers the hub while a search / result is showing.
  const [immersive, setImmersive] = useState(false);
  const partyState = useParty(myId);

  // A link / redirect to /play?section=… while the tab is already mounted.
  const requested = params.section;
  const [seen, setSeen] = useState(requested);
  if (requested !== seen) {
    setSeen(requested);
    if (requested) setSection(parsePlaySection(requested));
  }

  const change = useCallback((next: PlaySection) => {
    setSection(next);
    router.setParams({ section: next });
  }, []);

  const options = useMemo<SegmentOption<PlaySection>[]>(
    () => [
      { value: 'lobby', label: T('play.section.lobby') },
      { value: 'duo', label: T('play.section.duo') },
      { value: 'compete', label: T('play.section.compete') },
    ],
    [T],
  );

  const me = useMemo(
    () => ({ id: myId ?? '', username: profile?.username ?? '', display_name: profile?.display_name ?? T('common.you'), avatar_url: profile?.avatar_url ?? null }),
    [myId, profile, T],
  );

  return (
    <Screen padded={false}>
      {immersive ? null : (
        <>
          <PlayerBar displayName={me.display_name} avatarUrl={me.avatar_url} />
          <SegmentedControl
            value={section}
            options={options}
            onChange={change}
            accessibilityLabel={T('play.sectionsA11y')}
            style={{ marginHorizontal: spacing.lg, marginBottom: spacing.sm }}
          />
          {section === 'lobby' ? null : <PartyBar partyState={partyState} onPress={() => change('lobby')} />}
        </>
      )}
      <View style={{ flex: 1 }}>
        {section === 'lobby' ? (
          <LobbySection partyState={partyState} me={me} onOpenDuo={() => change('duo')} />
        ) : section === 'duo' ? (
          <DuoFinder onImmersiveChange={setImmersive} />
        ) : (
          <CompeteSection />
        )}
      </View>
    </Screen>
  );
}
