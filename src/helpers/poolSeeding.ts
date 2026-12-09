import type { Player } from "@/types/Player";
import { rankForSeeding } from "./bracketSeeding";
import { annulWithdrawnBouts } from "./withdrawal";

/**
 * Seed order for an elimination round from a pools round's results.
 *
 * - Withdrawn fencers are eliminated, and their bouts are annulled for
 *   everyone (FIE rule), before anything is counted.
 * - Only the pools round's bouts count; fencers with no bouts in it are
 *   left out. Callers check `unfencedPoolBouts` first, so that only happens
 *   to a fencer alone in their pool.
 * - Order: `rankForSeeding` (win percentage, then hit index, then hits
 *   scored; remaining ties at random).
 *
 * Returns copies with `matches` filtered to the pools round.
 */
export function rankForPoolSeeding(
  players: Player[],
  poolsRoundId: number,
  random: () => number = Math.random,
): Player[] {
  const inRound = annulWithdrawnBouts(players)
    .filter((p) => !p.player.withdrawn)
    .map((p) => ({
      ...p,
      player: { ...p.player },
      matches: p.matches.filter((m) => m.round_id === poolsRoundId),
    }))
    .filter((p) => p.matches.length > 0);

  return rankForSeeding(inRound, random);
}

/**
 * Pool bouts still to be fenced in the pools round: pairs of fencers in the
 * same pool (fencers with no pool count as one group) who haven't fenced each
 * other in it. Withdrawn fencers are left out: they are eliminated, so their
 * bouts are never due. Seeding waits until this is empty.
 */
export function unfencedPoolBouts(
  players: Player[],
  poolsRoundId: number,
): [string, string][] {
  const key = (a: string, b: string) => JSON.stringify(a < b ? [a, b] : [b, a]);
  const fenced = new Set(
    players.flatMap((p) =>
      p.matches.filter((m) => m.round_id === poolsRoundId).map((m) => key(m.player1, m.player2)),
    ),
  );

  const pools = new Map<number | null, string[]>();
  for (const p of players) {
    if (p.player.withdrawn) continue;
    const pool = pools.get(p.player.pool_id) ?? [];
    pool.push(p.player.player_name);
    pools.set(p.player.pool_id, pool);
  }

  const unfenced: [string, string][] = [];
  for (const names of pools.values()) {
    names.forEach((a, i) => {
      for (const b of names.slice(i + 1)) {
        if (!fenced.has(key(a, b))) unfenced.push([a, b]);
      }
    });
  }
  return unfenced;
}
