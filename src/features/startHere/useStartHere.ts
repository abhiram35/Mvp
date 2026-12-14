import { useCallback, useMemo } from 'react';
import { useUserId } from '../../providers/AuthProvider';
import { isSquadable } from '../games/art';
import { useGames } from '../games/useGames';
import { pickMainGame } from '../lobby/logic';
import { useLoader } from '../scrims/api';
import { fetchStartHere } from './api';
import { computeStartHere, type StartHereState } from './logic';
import { markStartHere } from './progress';

/**
 * Start-here state for the signed-in player. `state.visible` stays false until the data has loaded,
 * so the card never flashes for players who are already active.
 */
export function useStartHere(): { state: StartHereState; mainGameName: string | null; dismiss: () => void } {
  const myId = useUserId();
  const { byId } = useGames();
  const data = useLoader(() => (myId ? fetchStartHere(myId) : Promise.resolve(null)), `start-here:${myId}`);
  const { reload } = data;
  const loaded = data.data;

  const mainGame = useMemo(() => (loaded ? pickMainGame(loaded.gameIds, byId, isSquadable) : undefined), [loaded, byId]);
  const mainGameName = mainGame?.name ?? null;

  const state = useMemo<StartHereState>(() => {
    if (!loaded) return { visible: false, doneCount: 0, actions: [] };
    return computeStartHere({ signals: loaded.signals, local: loaded.local, mainGameName });
  }, [loaded, mainGameName]);

  const dismiss = useCallback(() => {
    void markStartHere('dismissed', myId).then(() => reload());
  }, [myId, reload]);

  return { state, mainGameName, dismiss };
}
