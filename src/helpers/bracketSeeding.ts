import type { Player } from "@/types/Player";
import { hitIndex } from "./hitIndex";
import winPercentage from "./winPercentage";

/** Hits scored by the player across their matches. */
export function hitsGiven(player: Player): number {
  return player.matches.reduce((sum, match) => {
    const isPlayer1 = match.player1 === player.player.player_name;
    return sum + (isPlayer1 ? match.player1_hits : match.player2_hits);
  }, 0);
}

/**
 * Seeding order over the players' matches as given: win percentage, then hit
 * index, then hits scored (all highest first). Fencers still tied are ordered
 * at random. Returns a new array; the players themselves aren't changed.
 */
export function rankForSeeding(
  players: Player[],
  random: () => number = Math.random,
): Player[] {
  return players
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

const BYE = -1;

/**
 * First-round pairs of seeds for an elimination bracket of `count` fencers,
 * in bracket order (1 v lowest, ...). Seeds beyond `count` are byes (-1).
 * Fewer than two fencers: no pairs.
 */
export function seedPairs(count: number): number[][] {
  if (count < 2) return [];

  const rounds = Math.ceil(Math.log2(count));
  const orBye = (seed: number) => (seed <= count ? seed : BYE);

  let pairs = [[1, 2]];
  for (let round = 1; round < rounds; round++) {
    const sum = Math.pow(2, round + 1) + 1;
    pairs = pairs.flatMap(([home, away]) => [
      [orBye(home), orBye(sum - home)],
      [orBye(sum - away), orBye(away)],
    ]);
  }
  return pairs;
}

/**
 * Gives each ranked fencer their `bracket_match` and `bracket_seed` (the
 * fencer at index i gets seed i + 1). Changes the players in place and
 * returns them two per bracket match, in bracket order, with `null` for a bye.
 */
export function assignSeeds(ranked: Player[]): (Player | null)[] {
  return seedPairs(ranked.length).flatMap((seeds, i) =>
    seeds.map((seed) => {
      const player = ranked[seed - 1] ?? null;
      if (player) {
        player.player.bracket_match = i + 1;
        player.player.bracket_seed = seed;
      }
      return player;
    }),
  );
}
