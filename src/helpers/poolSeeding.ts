import type { Player } from "@/types/Player";
import { hitIndex } from "./hitIndex";
import winPercentage from "./winPercentage";
import { annulWithdrawnBouts } from "./withdrawal";

/** Hits scored by the player across their matches. */
export function hitsGiven(player: Player): number {
  return player.matches.reduce((sum, match) => {
    const isPlayer1 = match.player1 === player.player.player_name;
    return sum + (isPlayer1 ? match.player1_hits : match.player2_hits);
  }, 0);
}

/**
 * Seed order for an elimination round from a pools round's results.
 *
 * - Withdrawn fencers are eliminated, and their bouts are annulled for
 *   everyone (FIE rule), before anything is counted.
 * - Only the pools round's bouts count; fencers with no bouts in it are
 *   eliminated (left out of the result).
 * - Order: win percentage, then hit index, then hits scored (all descending).
 * - Fencers still tied after that are ordered randomly.
 *
 * Returns copies with `matches` filtered to the pools round.
 */
export function rankForPoolSeeding(
  players: Player[],
  poolsRoundId: number,
  random: () => number = Math.random,
): Player[] {
  return annulWithdrawnBouts(players)
    .filter((p) => !p.player.withdrawn)
    .map((p) => ({
      ...p,
      player: { ...p.player },
      matches: p.matches.filter((m) => m.round_id === poolsRoundId),
    }))
    .filter((p) => p.matches.length > 0)
    .map((p) => ({
      p,
      pct: winPercentage(p),
      index: hitIndex(p),
      hits: hitsGiven(p),
      draw: random(),
    }))
    .sort(
      (a, b) =>
        b.pct - a.pct || b.index - a.index || b.hits - a.hits || a.draw - b.draw,
    )
    .map(({ p }) => p);
}
