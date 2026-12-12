import { describe, it, expect, vi, beforeEach } from "vitest";
import { INVALID_ID_PARAMS } from "@/helpers/__tests__/invalidIds";
import { POST } from "./route";
import { getRounds } from "@/database/getRounds";
import { getTournamentPlayers } from "@/database/getTournamentPlayers";
import { updatePlayersBracketSeeding } from "@/database/newPlayer";
import { getSession } from "@/helpers/getsession";
import type { Player } from "@/types/Player";
import type { MatchRow } from "@/types/MatchTypes";
import { ALREADY_SEEDED, POOL_BOUTS_UNFENCED } from "@/helpers/actionErrors";

vi.mock("@/database/getRounds", () => ({ getRounds: vi.fn() }));
vi.mock("@/database/getTournamentPlayers", () => ({
  getTournamentPlayers: vi.fn(),
}));
vi.mock("@/database/newPlayer", () => ({
  updatePlayersBracketSeeding: vi.fn(),
}));
vi.mock("@/helpers/getsession", () => ({ getSession: vi.fn() }));

const TID = 7;
const POOLS_ROUND = 5;
const ELIM_ROUND = 6;

const rounds = [
  { id: POOLS_ROUND, tournament_id: TID, round_order: 1, type: "pools" as const },
  { id: ELIM_ROUND, tournament_id: TID, round_order: 2, type: "elimination" as const },
];

let matchId = 0;
function bout(
  name: string,
  won: boolean,
  roundId: number,
  hits: [number, number] = won ? [5, 2] : [2, 5],
): MatchRow {
  return {
    id: ++matchId,
    match: 1,
    player1: name,
    player2: "Opponent",
    player1_hits: hits[0],
    player2_hits: hits[1],
    tournament_id: TID,
    round_id: roundId,
    winner: won ? name : "Opponent",
    submitted_by_token: null,
    submitted_at: null,
  };
}

// The ranking tests fence against an "Opponent" outside the tournament, so
// each fencer gets a pool of their own: nobody in it has bouts left to fence.
// The "unfenced pool bouts" tests below build real pools.
let poolId = 0;
function player(name: string, matches: MatchRow[], pool_id: number | null = ++poolId): Player {
  return {
    player: {
      player_name: name,
      tournament_id: TID,
      bracket_match: null,
      bracket_seed: null,
      pool_id,
      withdrawn: false,
    },
    matches,
  };
}

const params = (tournamentId: string, poolsRoundId: string) => ({
  params: Promise.resolve({ tournamentId, poolsRoundId }),
});
const request = () =>
  new Request(`http://localhost/api/tournament/${TID}/seed-from-pools/${POOLS_ROUND}`, {
    method: "POST",
  });

function seededArg() {
  const [tid, arg] = vi.mocked(updatePlayersBracketSeeding).mock.calls[0];
  expect(tid).toBe(TID);
  return arg.map((p) => [
    p.player.player_name,
    p.player.bracket_match,
    p.player.bracket_seed,
  ]);
}

describe("POST /api/tournament/[tournamentId]/seed-from-pools/[poolsRoundId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue({
      success: true,
      value: { name: "admin", role: "admin" },
    });
    vi.mocked(getRounds).mockResolvedValue({ success: true, value: rounds });
    vi.mocked(updatePlayersBracketSeeding).mockImplementation((_tid, players) =>
      Promise.resolve({ success: true, value: players.length }),
    );
  });

  it("returns 403 for anonymous callers without touching the DB", async () => {
    vi.mocked(getSession).mockResolvedValue({ success: false, error: "No cookie found" });

    const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

    expect(response.status).toBe(403);
    expect(getRounds).not.toHaveBeenCalled();
    expect(updatePlayersBracketSeeding).not.toHaveBeenCalled();
  });

  it("returns 403 for non-admin users", async () => {
    vi.mocked(getSession).mockResolvedValue({
      success: true,
      value: { name: "bob", role: "user" },
    });

    const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

    expect(response.status).toBe(403);
    expect(getRounds).not.toHaveBeenCalled();
  });

  it.each([
    ["abc", `${POOLS_ROUND}`],
    ...INVALID_ID_PARAMS.map((tid) => [tid, `${POOLS_ROUND}`]),
    ...INVALID_ID_PARAMS.map((rid) => [`${TID}`, rid]),
  ])("returns 400 for invalid ids (%j, %j)", async (tid, rid) => {
    const response = await POST(request(), params(tid, rid));

    expect(response.status).toBe(400);
    expect(await response.text()).toBe("Invalid parameters");
    expect(getRounds).not.toHaveBeenCalled();
    expect(getTournamentPlayers).not.toHaveBeenCalled();
    expect(updatePlayersBracketSeeding).not.toHaveBeenCalled();
  });

  it("returns 400 when rounds cannot be fetched", async () => {
    vi.mocked(getRounds).mockResolvedValue({ success: false, error: "db down" });

    const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

    expect(response.status).toBe(400);
    expect(getTournamentPlayers).not.toHaveBeenCalled();
  });

  it("returns 400 when the round does not belong to the tournament", async () => {
    const response = await POST(request(), params(`${TID}`, "999"));

    expect(response.status).toBe(400);
    expect(getRounds).toHaveBeenCalledWith(TID);
    expect(getTournamentPlayers).not.toHaveBeenCalled();
  });

  it("returns 400 when the round is not a pools round", async () => {
    const response = await POST(request(), params(`${TID}`, `${ELIM_ROUND}`));

    expect(response.status).toBe(400);
    expect(getTournamentPlayers).not.toHaveBeenCalled();
  });

  it("returns 400 when the pools round is not followed by an elimination round", async () => {
    // pools(1) → pools(2) → elimination(3): only pools(2) may seed the bracket
    vi.mocked(getRounds).mockResolvedValue({
      success: true,
      value: [
        { id: 4, tournament_id: TID, round_order: 1, type: "pools" as const },
        { id: POOLS_ROUND, tournament_id: TID, round_order: 2, type: "pools" as const },
        { id: ELIM_ROUND, tournament_id: TID, round_order: 3, type: "elimination" as const },
      ],
    });
    vi.mocked(getTournamentPlayers).mockResolvedValue({
      success: true,
      value: [
        player("A", [bout("A", true, 4), bout("A", true, POOLS_ROUND)]),
        player("B", [bout("B", false, 4), bout("B", false, POOLS_ROUND)]),
      ],
    });

    const earlier = await POST(request(), params(`${TID}`, "4"));
    expect(earlier.status).toBe(400);
    expect(getTournamentPlayers).not.toHaveBeenCalled();

    const last = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));
    expect(last.status).toBe(200);
  });

  it("returns 400 when no elimination round follows the pools round", async () => {
    vi.mocked(getRounds).mockResolvedValue({ success: true, value: [rounds[0]] });

    const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

    expect(response.status).toBe(400);
    expect(getTournamentPlayers).not.toHaveBeenCalled();
  });

  it("returns 400 when players cannot be fetched", async () => {
    vi.mocked(getTournamentPlayers).mockResolvedValue({ success: false, error: "db down" });

    const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

    expect(response.status).toBe(400);
    expect(updatePlayersBracketSeeding).not.toHaveBeenCalled();
  });

  it("returns 400 with fewer than two players", async () => {
    vi.mocked(getTournamentPlayers).mockResolvedValue({
      success: true,
      value: [player("Alone", [bout("Alone", true, POOLS_ROUND)])],
    });

    const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

    expect(response.status).toBe(400);
    expect(updatePlayersBracketSeeding).not.toHaveBeenCalled();
  });

  it("seeds by pools-round win % and eliminates fencers without pools bouts", async () => {
    vi.mocked(getTournamentPlayers).mockResolvedValue({
      success: true,
      value: [
        // 1 bout, 100%: top seed
        player("Solo", [bout("Solo", true, POOLS_ROUND)]),
        // 0/3 in pools; its 10 elimination wins (10/13 = 77% overall) would
        // lift it above Ace and Bob if other rounds were counted
        player("Cat", [
          bout("Cat", false, POOLS_ROUND),
          bout("Cat", false, POOLS_ROUND),
          bout("Cat", false, POOLS_ROUND),
          ...Array.from({ length: 10 }, () => bout("Cat", true, ELIM_ROUND)),
        ]),
        // no pools-round bouts: eliminated, even with elimination-round wins
        player("NoShow", [bout("NoShow", true, ELIM_ROUND)]),
        // 2/3 = 67%
        player("Bob", [
          bout("Bob", true, POOLS_ROUND),
          bout("Bob", true, POOLS_ROUND),
          bout("Bob", false, POOLS_ROUND),
        ]),
        // 3/4 = 75%
        player("Ace", [
          bout("Ace", true, POOLS_ROUND),
          bout("Ace", true, POOLS_ROUND),
          bout("Ace", true, POOLS_ROUND),
          bout("Ace", false, POOLS_ROUND),
        ]),
      ],
    });

    const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

    expect(response.status).toBe(200);
    // Ranking: Solo(1) Ace(2) Bob(3) Cat(4); 4-player bracket pairs 1v4, 3v2
    expect(seededArg()).toEqual([
      ["Solo", 1, 1],
      ["Cat", 1, 4],
      ["Bob", 2, 3],
      ["Ace", 2, 2],
    ]);

    const body = (await response.json()) as Player[];
    expect(body.map((p) => p.player.player_name)).toEqual(["Solo", "Cat", "NoShow", "Bob", "Ace"]);
    const byName = Object.fromEntries(body.map((p) => [p.player.player_name, p]));
    expect(byName.Solo.player).toMatchObject({ bracket_match: 1, bracket_seed: 1 });
    expect(byName.Ace.player).toMatchObject({ bracket_match: 2, bracket_seed: 2 });
    expect(byName.NoShow.player).toMatchObject({ bracket_match: null, bracket_seed: null });
    // Full match history is returned, not just the pools-round bouts
    expect(byName.Cat.matches).toHaveLength(13);
  });

  it("returns 400 when fewer than two fencers have pools-round bouts", async () => {
    vi.mocked(getTournamentPlayers).mockResolvedValue({
      success: true,
      value: [
        player("A", [bout("A", true, POOLS_ROUND)]),
        player("B", [bout("B", true, ELIM_ROUND)]),
        player("C", []),
      ],
    });

    const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

    expect(response.status).toBe(400);
    expect(updatePlayersBracketSeeding).not.toHaveBeenCalled();
  });

  it("ranks by win percentage, not by number of wins", async () => {
    vi.mocked(getTournamentPlayers).mockResolvedValue({
      success: true,
      value: [
        // 4/8 = 50%: more wins, lower percentage
        player("Many", [
          ...Array.from({ length: 4 }, () => bout("Many", true, POOLS_ROUND)),
          ...Array.from({ length: 4 }, () => bout("Many", false, POOLS_ROUND)),
        ]),
        // 2/2 = 100%
        player("Few", [bout("Few", true, POOLS_ROUND), bout("Few", true, POOLS_ROUND)]),
      ],
    });

    const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

    expect(response.status).toBe(200);
    expect(seededArg()).toEqual([
      ["Few", 1, 1],
      ["Many", 1, 2],
    ]);
  });

  it("breaks win-percentage ties by hit index", async () => {
    vi.mocked(getTournamentPlayers).mockResolvedValue({
      success: true,
      value: [
        player("Low", [
          bout("Low", true, POOLS_ROUND, [5, 4]),
          bout("Low", false, POOLS_ROUND, [4, 5]),
        ]),
        player("High", [
          bout("High", true, POOLS_ROUND, [5, 0]),
          bout("High", false, POOLS_ROUND, [4, 5]),
        ]),
      ],
    });

    const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

    expect(response.status).toBe(200);
    expect(seededArg()).toEqual([
      ["High", 1, 1],
      ["Low", 1, 2],
    ]);
  });

  it("gives the top seed a bye with three players", async () => {
    vi.mocked(getTournamentPlayers).mockResolvedValue({
      success: true,
      value: [
        player("C", [bout("C", false, POOLS_ROUND), bout("C", false, POOLS_ROUND)]),
        player("A", [bout("A", true, POOLS_ROUND), bout("A", true, POOLS_ROUND)]),
        player("B", [bout("B", true, POOLS_ROUND), bout("B", false, POOLS_ROUND)]),
      ],
    });

    const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

    expect(response.status).toBe(200);
    // seeds: [[1, bye], [3, 2]]
    expect(seededArg()).toEqual([
      ["A", 1, 1],
      ["C", 2, 3],
      ["B", 2, 2],
    ]);
  });

  it("returns 400 when saving the seeding fails", async () => {
    vi.mocked(getTournamentPlayers).mockResolvedValue({
      success: true,
      value: [
        player("A", [bout("A", true, POOLS_ROUND), bout("A", true, POOLS_ROUND)]),
        player("B", [bout("B", false, POOLS_ROUND), bout("B", false, POOLS_ROUND)]),
      ],
    });
    vi.mocked(updatePlayersBracketSeeding).mockResolvedValue({
      success: false,
      error: "Error updating player bracket seeding",
    });

    const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

    expect(response.status).toBe(400);
  });

  const twoFencers = () => [
    player("A", [bout("A", true, POOLS_ROUND), bout("A", true, POOLS_ROUND)]),
    player("B", [bout("B", false, POOLS_ROUND), bout("B", false, POOLS_ROUND)]),
  ];

  it("returns 409 without writing when the tournament is already seeded", async () => {
    const [a, b] = twoFencers();
    a.player.bracket_match = 1;
    a.player.bracket_seed = 1;
    vi.mocked(getTournamentPlayers).mockResolvedValue({ success: true, value: [a, b] });

    const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

    expect(response.status).toBe(409);
    expect(await response.text()).toBe(ALREADY_SEEDED);
    expect(updatePlayersBracketSeeding).not.toHaveBeenCalled();
  });

  it("returns 409 when another request seeded the tournament first", async () => {
    vi.mocked(getTournamentPlayers).mockResolvedValue({ success: true, value: twoFencers() });
    vi.mocked(updatePlayersBracketSeeding).mockResolvedValue({
      success: false,
      error: ALREADY_SEEDED,
    });

    const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

    expect(response.status).toBe(409);
    expect(await response.text()).toBe(ALREADY_SEEDED);
  });

  it("returns the eliminated fencers with no bracket fields", async () => {
    // A stale bracket_match with no seed doesn't count as seeded, and is cleared
    const stale = player("NoShow", []);
    stale.player.bracket_match = 3;
    vi.mocked(getTournamentPlayers).mockResolvedValue({
      success: true,
      value: [...twoFencers(), stale],
    });

    const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

    expect(response.status).toBe(200);
    const body = (await response.json()) as Player[];
    expect(body.find((p) => p.player.player_name === "NoShow")!.player).toMatchObject({
      bracket_match: null,
      bracket_seed: null,
    });
  });

  describe("unfenced pool bouts", () => {
    /** A pools-round bout between two fencers; p1 wins. */
    const between = (p1: string, p2: string, roundId = POOLS_ROUND): MatchRow => ({
      ...bout(p1, true, roundId),
      player2: p2,
    });
    const pool = (names: string[], bouts: MatchRow[], pool_id: number | null = 1) =>
      names.map((name) =>
        player(name, bouts.filter((m) => m.player1 === name || m.player2 === name), pool_id),
      );

    it("refuses with 409 and lists the bouts still to fence, without writing", async () => {
      vi.mocked(getTournamentPlayers).mockResolvedValue({
        success: true,
        value: pool(["A", "B", "C"], [between("A", "B")]),
      });

      const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: POOL_BOUTS_UNFENCED,
        unfenced: [
          ["A", "C"],
          ["B", "C"],
        ],
      });
      expect(updatePlayersBracketSeeding).not.toHaveBeenCalled();
    });

    it("doesn't count bouts from another round", async () => {
      vi.mocked(getTournamentPlayers).mockResolvedValue({
        success: true,
        value: pool(["A", "B"], [between("A", "B", 4)]),
      });

      const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

      expect(response.status).toBe(409);
      expect(updatePlayersBracketSeeding).not.toHaveBeenCalled();
    });

    it("seeds once every pool is complete, eliminating withdrawn fencers who didn't finish", async () => {
      const wd = player("Wd", [between("Wd", "A")], 1);
      wd.player.withdrawn = true;
      vi.mocked(getTournamentPlayers).mockResolvedValue({
        success: true,
        value: [
          ...pool(["A", "B", "C"], [between("A", "B"), between("A", "C"), between("B", "C")]),
          wd,
          ...pool(["D", "E"], [between("D", "E")], 2),
        ],
      });

      const response = await POST(request(), params(`${TID}`, `${POOLS_ROUND}`));

      expect(response.status).toBe(200);
      const seeded = seededArg().map(([name]) => name);
      expect(seeded.sort()).toEqual(["A", "B", "C", "D", "E"]);
    });
  });
});
