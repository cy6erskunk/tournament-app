import type { Player } from "@/types/Player";

/**
 * Annuls the bouts of withdrawn fencers, as in FIE rules: a withdrawn fencer's
 * bouts are removed from their own record and from their opponents' records, so
 * the remaining fencers are compared on the same set of opponents.
 *
 * `annulled` picks whose bouts are annulled (default: every withdrawn fencer).
 *
 * Returns copies; the input is not modified.
 */
export function annulWithdrawnBouts(
  players: Player[],
  annulled: (p: Player) => boolean = (p) => p.player.withdrawn,
): Player[] {
  const withdrawn = new Set(players.filter(annulled).map((p) => p.player.player_name));
  if (!withdrawn.size) return players;

  return players.map((p) => ({
    ...p,
    matches: withdrawn.has(p.player.player_name)
      ? []
      : p.matches.filter((m) => !withdrawn.has(m.player1) && !withdrawn.has(m.player2)),
  }));
}

/**
 * Pools standings: the bouts of fencers who withdrew before being seeded are
 * annulled, matching the seeding, which left them out. A fencer who withdrew
 * after being seeded keeps their pools results.
 */
export function annulForStandings(players: Player[]): Player[] {
  return annulWithdrawnBouts(players, (p) => p.player.withdrawn && !p.player.bracket_seed);
}

/** Withdrawn fencers moved to the end, keeping the order within each group. */
export function withdrawnLast<T extends Player | null>(players: T[]): T[] {
  return [
    ...players.filter((p) => !p?.player.withdrawn),
    ...players.filter((p) => p?.player.withdrawn),
  ];
}
