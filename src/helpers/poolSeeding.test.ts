import { describe, it, expect } from "vitest";
import { hitsGiven, rankForPoolSeeding } from "./poolSeeding";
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
    player: { player_name: name, tournament_id: 1, bracket_match: null, bracket_seed: null, pool_id: null },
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

  it("does not modify the input players", () => {
    const input = [player("A", [bout("A", 5, 0), bout("A", 5, 0, OTHER)])];
    const ranked = rankForPoolSeeding(input, POOLS);
    ranked[0].player.bracket_seed = 1;
    expect(input[0].matches).toHaveLength(2);
    expect(input[0].player.bracket_seed).toBeNull();
  });
});
