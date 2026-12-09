import { describe, it, expect } from "vitest";
import { hitsGiven } from "./bracketSeeding";
import { rankForPoolSeeding, unfencedPoolBouts } from "./poolSeeding";
import type { Player } from "@/types/Player";
import type { MatchRow } from "@/types/MatchTypes";

const POOLS = 5;
const OTHER = 6;

let id = 0;
/** A bout for `name` scoring `given` and receiving `taken` hits. */
function bout(name: string, given: number, taken: number, roundId = POOLS, asPlayer2 = false): MatchRow {
  const winner = given > taken ? name : "Opp";
  return {
    id: ++id,
    match: 1,
    player1: asPlayer2 ? "Opp" : name,
    player2: asPlayer2 ? name : "Opp",
    player1_hits: asPlayer2 ? taken : given,
    player2_hits: asPlayer2 ? given : taken,
    tournament_id: 1,
    round_id: roundId,
    winner,
    submitted_by_token: null,
    submitted_at: null,
  };
}

function player(name: string, matches: MatchRow[]): Player {
  return {
    player: { player_name: name, tournament_id: 1, bracket_match: null, bracket_seed: null, pool_id: null, withdrawn: false },
    matches,
  };
}

const names = (ps: Player[]) => ps.map((p) => p.player.player_name);

describe("hitsGiven", () => {
  it("sums the player's own hits whichever side they fenced on", () => {
    expect(hitsGiven(player("A", [bout("A", 5, 1), bout("A", 3, 5, POOLS, true)]))).toBe(8);
  });
});

describe("rankForPoolSeeding", () => {
  it("orders by win percentage first", () => {
    const ranked = rankForPoolSeeding(
      [
        player("Half", [bout("Half", 5, 0), bout("Half", 0, 5)]),
        player("All", [bout("All", 5, 4)]),
        player("None", [bout("None", 4, 5), bout("None", 4, 5)]),
      ],
      POOLS,
    );
    expect(names(ranked)).toEqual(["All", "Half", "None"]);
  });

  it("breaks win-percentage ties by hit index", () => {
    const ranked = rankForPoolSeeding(
      [
        player("Low", [bout("Low", 5, 4)]), // index +1
        player("High", [bout("High", 5, 0)]), // index +5
      ],
      POOLS,
    );
    expect(names(ranked)).toEqual(["High", "Low"]);
  });

  it("breaks win-percentage and index ties by hits scored", () => {
    const ranked = rankForPoolSeeding(
      [
        player("Fewer", [bout("Fewer", 3, 1)]), // index +2, 3 hits
        player("More", [bout("More", 5, 3)]), // index +2, 5 hits
      ],
      POOLS,
    );
    expect(names(ranked)).toEqual(["More", "Fewer"]);
  });

  it("orders fencers tied on all three at random", () => {
    const tied = () => [player("X", [bout("X", 5, 3)]), player("Y", [bout("Y", 5, 3)])];
    // random() is called once per fencer, in input order; lower draws rank higher
    const draws = (values: number[]) => () => values.shift()!;

    expect(names(rankForPoolSeeding(tied(), POOLS, draws([0.9, 0.1])))).toEqual(["Y", "X"]);
    expect(names(rankForPoolSeeding(tied(), POOLS, draws([0.1, 0.9])))).toEqual(["X", "Y"]);
  });

  it("does not use the random draw when the stats differ", () => {
    // draws favour Low, but Low is behind on hits scored
    const draws = [0.1, 0.9];
    const ranked = rankForPoolSeeding(
      [player("Low", [bout("Low", 3, 1)]), player("High", [bout("High", 5, 3)])],
      POOLS,
      () => draws.shift()!,
    );
    expect(names(ranked)).toEqual(["High", "Low"]);
  });

  it("counts only the pools round's bouts and eliminates fencers without any", () => {
    const ranked = rankForPoolSeeding(
      [
        player("Elim", [bout("Elim", 5, 0, OTHER), bout("Elim", 5, 0, OTHER)]),
        player("Pool", [bout("Pool", 0, 5), bout("Pool", 5, 0, OTHER)]),
        player("Nobody", []),
      ],
      POOLS,
    );
    expect(names(ranked)).toEqual(["Pool"]);
    expect(ranked[0].matches).toHaveLength(1);
  });

  it("eliminates withdrawn fencers and annuls their bouts for everyone else", () => {
    // A beat W, B lost to W; A and B beat each other once each (1 win, 1 loss)
    const vsW = (name: string, won: boolean): MatchRow => ({
      ...bout(name, won ? 5 : 1, won ? 1 : 5),
      player2: "W",
      winner: won ? name : "W",
    });
    const ab: MatchRow = { ...bout("A", 5, 4), player2: "B", winner: "A" };
    const ba: MatchRow = { ...bout("B", 5, 0), player2: "A", winner: "B" };
    const players = [
      player("A", [vsW("A", true), ab, ba]),
      player("B", [vsW("B", false), ab, ba]),
      { ...player("W", [vsW("A", true), vsW("B", false)]), player: { ...player("W", []).player, withdrawn: true } },
    ];

    const ranked = rankForPoolSeeding(players, POOLS);

    // With W's bouts counted, A (2/3) would lead B (1/3). Annulled, both are
    // 1/2, and B's +4 index beats A's -4.
    expect(names(ranked)).toEqual(["B", "A"]);
    expect(ranked.map((p) => p.matches.length)).toEqual([2, 2]);
  });

  it("does not modify the input players", () => {
    const input = [player("A", [bout("A", 5, 0), bout("A", 5, 0, OTHER)])];
    const ranked = rankForPoolSeeding(input, POOLS);
    ranked[0].player.bracket_seed = 1;
    expect(input[0].matches).toHaveLength(2);
    expect(input[0].player.bracket_seed).toBeNull();
  });
});

describe("unfencedPoolBouts", () => {
  /** A bout between two fencers in `roundId`; p1 wins. */
  const between = (p1: string, p2: string, roundId = POOLS): MatchRow => ({
    ...bout(p1, 5, 2, roundId),
    player2: p2,
    winner: p1,
  });
  /** Fencers with their pool, given the tournament's bouts. */
  const fencers = (pools: Record<string, number | null>, bouts: MatchRow[], withdrawn: string[] = []) =>
    Object.entries(pools).map(([name, pool_id]) => ({
      player: { ...player(name, []).player, pool_id, withdrawn: withdrawn.includes(name) },
      matches: bouts.filter((m) => m.player1 === name || m.player2 === name),
    }));

  it("is empty when everyone in each pool has fenced everyone else", () => {
    const all = [between("A", "B"), between("C", "A"), between("B", "C")];
    expect(unfencedPoolBouts(fencers({ A: 1, B: 1, C: 1 }, all), POOLS)).toEqual([]);
  });

  it("lists each pair of pool-mates who haven't fenced each other, once", () => {
    expect(unfencedPoolBouts(fencers({ A: 1, B: 1, C: 1 }, [between("A", "B")]), POOLS)).toEqual([
      ["A", "C"],
      ["B", "C"],
    ]);
  });

  it("doesn't expect bouts between fencers in different pools", () => {
    const bouts = [between("A", "B"), between("C", "D")];
    expect(unfencedPoolBouts(fencers({ A: 1, B: 1, C: 2, D: 2 }, bouts), POOLS)).toEqual([]);
  });

  it("treats fencers with no pool as one group", () => {
    expect(unfencedPoolBouts(fencers({ A: null, B: null, C: 1 }, []), POOLS)).toEqual([["A", "B"]]);
  });

  it("counts only bouts in the pools round", () => {
    expect(unfencedPoolBouts(fencers({ A: 1, B: 1 }, [between("A", "B", OTHER)]), POOLS)).toEqual([
      ["A", "B"],
    ]);
  });

  it("never expects bouts from withdrawn fencers", () => {
    const bouts = [between("A", "B")];
    expect(unfencedPoolBouts(fencers({ A: 1, B: 1, Wd: 1 }, bouts, ["Wd"]), POOLS)).toEqual([]);
  });
});
