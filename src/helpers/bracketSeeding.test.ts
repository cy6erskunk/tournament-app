import { describe, it, expect } from "vitest";
import { assignSeeds, rankForSeeding, seedPairs } from "./bracketSeeding";
import type { Player } from "@/types/Player";
import type { MatchRow } from "@/types/MatchTypes";

let id = 0;
function bout(name: string, mine: number, theirs: number): MatchRow {
  return {
    id: ++id,
    match: 1,
    player1: name,
    player2: "Opponent",
    player1_hits: mine,
    player2_hits: theirs,
    tournament_id: 1,
    round_id: 1,
    winner: mine > theirs ? name : "Opponent",
    submitted_by_token: null,
    submitted_at: null,
  };
}

function player(name: string, matches: MatchRow[] = []): Player {
  return {
    player: {
      player_name: name,
      tournament_id: 1,
      bracket_match: null,
      bracket_seed: null,
      pool_id: null,
      withdrawn: false,
    },
    matches,
  };
}

const names = (players: (Player | null)[]) => players.map((p) => p?.player.player_name ?? null);

describe("seedPairs", () => {
  it.each([
    [0, []],
    [1, []],
    [2, [[1, 2]]],
    [3, [[1, -1], [3, 2]]],
    [4, [[1, 4], [3, 2]]],
    [5, [[1, -1], [5, 4], [3, -1], [-1, 2]]],
    [8, [[1, 8], [5, 4], [3, 6], [7, 2]]],
  ])("pairs %i fencers as %j", (count, pairs) => {
    expect(seedPairs(count)).toEqual(pairs);
  });

  it("gives every seed exactly one slot and fills a power-of-two bracket", () => {
    const pairs = seedPairs(13);
    expect(pairs).toHaveLength(8);
    expect(pairs.flat().filter((s) => s > 0).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 13 }, (_, i) => i + 1),
    );
  });
});

describe("assignSeeds", () => {
  it("sets bracket_match and bracket_seed by rank, with null for byes", () => {
    const ranked = [player("A"), player("B"), player("C")];

    const slots = assignSeeds(ranked);

    expect(names(slots)).toEqual(["A", null, "C", "B"]);
    expect(ranked.map((p) => [p.player.bracket_match, p.player.bracket_seed])).toEqual([
      [1, 1],
      [2, 2],
      [2, 3],
    ]);
  });

  it("assigns nothing to fewer than two fencers", () => {
    const alone = player("A");
    expect(assignSeeds([alone])).toEqual([]);
    expect(alone.player.bracket_seed).toBeNull();
  });
});

describe("rankForSeeding", () => {
  it("orders by win %, then hit index, then hits scored", () => {
    const ranked = rankForSeeding([
      player("Loser", [bout("Loser", 0, 5)]),
      // 50%, index 0, 9 hits
      player("FewerHits", [bout("FewerHits", 5, 4), bout("FewerHits", 4, 5)]),
      // 50%, index 0, 10 hits
      player("MoreHits", [bout("MoreHits", 5, 4), bout("MoreHits", 5, 6)]),
      // 50%, index +4
      player("Index", [bout("Index", 5, 0), bout("Index", 4, 5)]),
      player("Winner", [bout("Winner", 5, 0)]),
    ]);

    expect(names(ranked)).toEqual(["Winner", "Index", "MoreHits", "FewerHits", "Loser"]);
  });

  it("breaks remaining ties with the random draw", () => {
    const tied = () => [player("X", [bout("X", 5, 3)]), player("Y", [bout("Y", 5, 3)])];
    const draws = (values: number[]) => () => values.shift()!;

    expect(names(rankForSeeding(tied(), draws([0.9, 0.1])))).toEqual(["Y", "X"]);
    expect(names(rankForSeeding(tied(), draws([0.1, 0.9])))).toEqual(["X", "Y"]);
  });

  it("doesn't change the input array", () => {
    const input = [player("L", [bout("L", 0, 5)]), player("W", [bout("W", 5, 0)])];
    rankForSeeding(input);
    expect(names(input)).toEqual(["L", "W"]);
  });
});
