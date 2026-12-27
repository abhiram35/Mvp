// Game Spaces: the app is organised around the game you pick. The selected game (or All games)
// is remembered on the phone, filters Home, Clips, Lobbies and Scrims by default, and, unless the
// player turns "Game colours" off, gives the whole app that game's colour (TintProvider).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase } from '../../lib/supabase';
import type { Game } from '../../lib/types';
import { useUserId } from '../../providers/AuthProvider';
import { TintProvider } from '../../theme';
import { useGames } from '../games/useGames';
import { gameAccent } from './accents';
import { orderSpaceGames, type MyGameRow } from './logic';

const GAME_KEY = 'gg.space.game';
const COLOURS_KEY = 'gg.space.colours';
const ALL = 'all';

interface SpaceState {
  /** null = All games. */
  gameId: string | null;
  game: Game | undefined;
  setGameId: (id: string | null) => void;
  /** My games in rail order (playing now first). */
  myGames: Game[];
  /** The game's colour for the theme (null on All games, or with Game colours off). */
  accent: string | null;
  colours: boolean;
  setColours: (on: boolean) => void;
  reloadMyGames: () => void;
}

const SpaceContext = createContext<SpaceState | null>(null);

// My games rarely change: share one load across mounts for a minute.
let myGamesCache: { uid: string; at: number; rows: MyGameRow[] } | null = null;
async function fetchMyGames(uid: string, force: boolean): Promise<MyGameRow[]> {
  if (!force && myGamesCache && myGamesCache.uid === uid && Date.now() - myGamesCache.at < 60_000) return myGamesCache.rows;
  const { data, error } = await supabase.from('profile_games').select('game_id, play_status, rank, created_at').eq('profile_id', uid);
  if (error) throw error;
  const rows = (data ?? []) as MyGameRow[];
  myGamesCache = { uid, at: Date.now(), rows };
  return rows;
}

export function SpaceProvider({ children }: { children: ReactNode }) {
  const uid = useUserId();
  const { games, byId } = useGames();
  const [saved, setSaved] = useState<{ loaded: boolean; picked: boolean; gameId: string | null; colours: boolean }>({
    loaded: false,
    picked: false,
    gameId: null,
    colours: true,
  });
  const [rows, setRows] = useState<MyGameRow[]>([]);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    Promise.all([AsyncStorage.getItem(GAME_KEY), AsyncStorage.getItem(COLOURS_KEY)])
      .then(([g, c]) => {
        if (live) setSaved({ loaded: true, picked: g !== null, gameId: g && g !== ALL ? g : null, colours: c !== 'off' });
      })
      .catch(() => live && setSaved((s) => ({ ...s, loaded: true })));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!uid) return;
    let live = true;
    fetchMyGames(uid, version > 0).then(
      (r) => live && setRows(r),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [uid, version]);

  const myGames = useMemo(() => orderSpaceGames(rows, games), [rows, games]);

  // Until the player picks a space, Home opens on the game they play (not saved, so it follows
  // their profile), so the first screen is about something they care about.
  const firstGame = myGames[0]?.id ?? null;

  const setGameId = useCallback((id: string | null) => {
    setSaved((s) => ({ ...s, picked: true, gameId: id }));
    AsyncStorage.setItem(GAME_KEY, id ?? ALL).catch(() => undefined);
  }, []);
  const setColours = useCallback((on: boolean) => {
    setSaved((s) => ({ ...s, colours: on }));
    AsyncStorage.setItem(COLOURS_KEY, on ? 'on' : 'off').catch(() => undefined);
  }, []);
  const reloadMyGames = useCallback(() => setVersion((v) => v + 1), []);

  // A saved game that no longer exists (or a hidden one) falls back to All games. While the game
  // list is still loading, keep the saved id so the colour doesn't flash.
  const wanted = saved.picked ? saved.gameId : firstGame;
  const game = wanted ? byId(wanted) : undefined;
  const gameId = game && game.id !== 'other' ? game.id : wanted && games.length === 0 ? wanted : null;
  const accent = saved.colours ? gameAccent(gameId) : null;

  const value = useMemo<SpaceState>(
    () => ({ gameId, game, setGameId, myGames, accent, colours: saved.colours, setColours, reloadMyGames }),
    [gameId, game, setGameId, myGames, accent, saved.colours, setColours, reloadMyGames],
  );

  return (
    <SpaceContext.Provider value={value}>
      <TintProvider accent={accent}>{children}</TintProvider>
    </SpaceContext.Provider>
  );
}

const NO_SPACE: SpaceState = {
  gameId: null,
  game: undefined,
  setGameId: () => undefined,
  myGames: [],
  accent: null,
  colours: true,
  setColours: () => undefined,
  reloadMyGames: () => undefined,
};

/** The current Game Space. Outside the provider (tests, previews) it's All games. */
export function useSpace(): SpaceState {
  return useContext(SpaceContext) ?? NO_SPACE;
}
