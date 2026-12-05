import { describe, it, expect } from "vitest";
import { annulForStandings, annulWithdrawnBouts, withdrawnLast } from "./withdrawal";
import type { Player } from "@/types/Player";
import type { MatchRow } from "@/types/MatchTypes";

let id = 0;
function bout(p1: string, p2: string, winner: string): MatchRow {
  return {
    id: ++id,
    match: 1,
    player1: p1,
    player2: p2,
    player1_hits: 5,
    player2_hits: 3,
    tournament_id: 1,
    round_id: 1,
    winner,
    submitted_by_token: null,
    submitted_at: null,
  };
}
function player(name: string, matches: MatchRow[], withdrawn = false): Player {
  return {
    player: { player_name: name, tournament_id: 1, bracket_match: null, bracket_seed: null, pool_id: 1, withdrawn },
    matches,
  };
}

const ab = bout("A", "B", "A");
const ac = bout("A", "C", "C");
const bc = bout("B", "C", "B");

describe("annulWithdrawnBouts", () => {
  it("removes every bout involving a withdrawn fencer, from both sides", () => {
    const players = [player("A", [ab, ac]), player("B", [ab, bc]), player("C", [ac, bc], true)];

    const result = annulWithdrawnBouts(players);

    expect(result.map((p) => p.matches)).toEqual([[ab], [ab], []]);
  });

  it("annuls bouts between two withdrawn fencers too", () => {
    const players = [player("A", [ab]), player("B", [ab, bc], true), player("C", [bc], true)];

    expect(annulWithdrawnBouts(players).map((p) => p.matches)).toEqual([[], [], []]);
  });

  it("returns the players unchanged when nobody has withdrawn", () => {
    const players = [player("A", [ab]), player("B", [ab])];

    expect(annulWithdrawnBouts(players)).toBe(players);
  });

  it("does not modify the input", () => {
    const players = [player("A", [ab, ac]), player("C", [ac], true)];

    annulWithdrawnBouts(players);

    expect(players[0].matches).toEqual([ab, ac]);
    expect(players[1].matches).toEqual([ac]);
  });
});

describe("annulForStandings", () => {
  const seeded = (p: Player, n: number): Player => ({
    ...p,
    player: { ...p.player, bracket_match: 1, bracket_seed: n },
  });

  it("annuls the bouts of a fencer who withdrew before being seeded", () => {
    const players = [seeded(player("A", [ab, ac]), 1), seeded(player("B", [ab, bc]), 2), player("C", [ac, bc], true)];

    expect(annulForStandings(players).map((p) => p.matches)).toEqual([[ab], [ab], []]);
  });

  it("keeps the bouts of a fencer who withdrew after being seeded", () => {
    const players = [seeded(player("A", [ab, ac]), 1), seeded(player("B", [ab, bc]), 2), seeded(player("C", [ac, bc], true), 3)];

    expect(annulForStandings(players)).toBe(players);
  });

  it("annuls before any seeding", () => {
    const players = [player("A", [ab, ac]), player("C", [ac], true)];

    expect(annulForStandings(players).map((p) => p.matches)).toEqual([[ab], []]);
  });
});

describe("withdrawnLast", () => {
  it("moves withdrawn fencers to the end and keeps the order otherwise", () => {
    const players = [player("W1", [], true), player("A", []), player("W2", [], true), player("B", [])];

    expect(withdrawnLast(players).map((p) => p.player.player_name)).toEqual(["A", "B", "W1", "W2"]);
  });

  it("keeps empty slots with the fencers still in", () => {
    const w = player("W", [], true);
    const a = player("A", []);

    expect(withdrawnLast([w, null, a])).toEqual([null, a, w]);
  });
});
