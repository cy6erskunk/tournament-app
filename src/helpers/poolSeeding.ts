import type { Player } from "@/types/Player";
import { rankForSeeding } from "./bracketSeeding";
import { annulWithdrawnBouts } from "./withdrawal";

/**
 * Seed order for an elimination round from a pools round's results.
 *
 * - Withdrawn fencers are eliminated, and their bouts are annulled for
 *   everyone (FIE rule), before anything is counted.
 * - Only the pools round's bouts count; fencers with no bouts in it are
 *   eliminated (left out of the result).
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
