import type { Player } from "@/types/Player";

/**
 * Annuls the bouts of withdrawn fencers, as in FIE rules: a withdrawn fencer's
 * bouts are removed from their own record and from their opponents' records, so
 * the remaining fencers are compared on the same set of opponents.
 *
 * Returns copies; the input is not modified.
 */
export function annulWithdrawnBouts(players: Player[]): Player[] {
  const withdrawn = new Set(
    players.filter((p) => p.player.withdrawn).map((p) => p.player.player_name),
  );
  if (!withdrawn.size) return players;

  return players.map((p) => ({
    ...p,
    matches: p.player.withdrawn
      ? []
      : p.matches.filter((m) => !withdrawn.has(m.player1) && !withdrawn.has(m.player2)),
  }));
}

/** Withdrawn fencers moved to the end, keeping the order within each group. */
export function withdrawnLast<T extends Player | null>(players: T[]): T[] {
  return [
    ...players.filter((p) => !p?.player.withdrawn),
    ...players.filter((p) => p?.player.withdrawn),
  ];
}
