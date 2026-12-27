// Which game's art sits behind a profile (pure, unit-tested).

interface CoverCandidate {
  game_id: string;
  rank?: string | null;
  play_status?: string | null;
}

/** The game they're playing now, else their first ranked game, else their first game. */
export function coverGameId(games: readonly CoverCandidate[]): string | null {
  const playing = games.find((g) => g.play_status === 'playing');
  if (playing) return playing.game_id;
  const ranked = games.find((g) => !!g.rank?.trim());
  if (ranked) return ranked.game_id;
  return games[0]?.game_id ?? null;
}
