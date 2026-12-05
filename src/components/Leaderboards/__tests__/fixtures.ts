import type { Player } from "@/types/Player";
import type { MatchRow } from "@/types/MatchTypes";
import type { PoolRow } from "@/database/getPools";

let id = 0;

/** A bout won or lost by `name` against an anonymous opponent. */
export function bout(name: string, won: boolean, roundId: number | null = null): MatchRow {
  return {
    id: ++id,
    match: 1,
    player1: name,
    player2: "Opponent",
    player1_hits: won ? 5 : 2,
    player2_hits: won ? 2 : 5,
    tournament_id: 1,
    round_id: roundId,
    winner: won ? name : "Opponent",
    submitted_by_token: null,
    submitted_at: null,
  };
}

export function player(name: string, poolId: number | null, matches: MatchRow[]): Player {
  return {
    player: {
      player_name: name,
      tournament_id: 1,
      bracket_match: null,
      bracket_seed: null,
      pool_id: poolId,
    },
    matches,
  };
}

export const pool1: PoolRow = { id: 1, tournament_id: 1, name: "Pool 1" };
export const pool2: PoolRow = { id: 2, tournament_id: 1, name: "Pool 2" };

// Pool 1: Ann 2/2, Ben 0/2 · Pool 2: Dee 2/2, Cid 1/2 · no pool: Eve 1/2
export const ann = player("Ann", 1, [bout("Ann", true), bout("Ann", true)]);
export const ben = player("Ben", 1, [bout("Ben", false), bout("Ben", false)]);
export const cid = player("Cid", 2, [bout("Cid", true), bout("Cid", false)]);
export const dee = player("Dee", 2, [bout("Dee", true), bout("Dee", true)]);
export const eve = player("Eve", null, [bout("Eve", true), bout("Eve", false)]);

export function baseContext(overrides: Record<string, unknown> = {}) {
  return {
    loading: false,
    tournament: { id: 1, name: "Spring Cup" },
    players: [ben, ann, cid, dee],
    pools: [pool1],
    rounds: [],
    activeRound: 1,
    ...overrides,
  };
}
