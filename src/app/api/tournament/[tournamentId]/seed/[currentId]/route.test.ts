import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET } from "./route";
import { getRounds } from "@/database/getRounds";
import { getTournamentPlayers } from "@/database/getTournamentPlayers";
import { addPlayers } from "@/database/newPlayer";
import { getSession } from "@/helpers/getsession";
import type { Player } from "@/types/Player";
import { ALREADY_SEEDED } from "@/helpers/actionErrors";

vi.mock("@/database/getRounds", () => ({ getRounds: vi.fn() }));
vi.mock("@/database/getTournamentPlayers", () => ({
  getTournamentPlayers: vi.fn(),
}));
vi.mock("@/database/newPlayer", () => ({ addPlayers: vi.fn() }));
vi.mock("@/helpers/getsession", () => ({ getSession: vi.fn() }));

const SOURCE = 3;
const TARGET = 9;
const params = () => ({
  params: Promise.resolve({ tournamentId: `${SOURCE}`, currentId: `${TARGET}` }),
});
const request = () => new Request(`http://localhost/api/tournament/${SOURCE}/seed/${TARGET}`);

function player(name: string): Player {
  return {
    player: { player_name: name, tournament_id: SOURCE, bracket_match: null, bracket_seed: null, pool_id: null, withdrawn: false },
    matches: [],
  };
}

describe("GET /api/tournament/[tournamentId]/seed/[currentId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue({ success: true, value: { name: "admin", role: "admin" } });
    vi.mocked(getTournamentPlayers).mockResolvedValue({ success: true, value: [player("A"), player("B")] });
    vi.mocked(addPlayers).mockResolvedValue({ success: true, value: 2 });
  });

  it("refuses to seed a tournament whose elimination round follows a pools round", async () => {
    vi.mocked(getRounds).mockResolvedValue({
      success: true,
      value: [
        { id: 1, tournament_id: TARGET, round_order: 1, type: "pools" },
        { id: 2, tournament_id: TARGET, round_order: 2, type: "elimination" },
      ],
    });

    const response = await GET(request(), params());

    expect(response.status).toBe(400);
    expect(getRounds).toHaveBeenCalledWith(TARGET);
    expect(addPlayers).not.toHaveBeenCalled();
  });

  it("still seeds a tournament whose pools round comes after the elimination round", async () => {
    vi.mocked(getRounds).mockResolvedValue({
      success: true,
      value: [
        { id: 2, tournament_id: TARGET, round_order: 1, type: "elimination" },
        { id: 3, tournament_id: TARGET, round_order: 2, type: "pools" },
      ],
    });

    const response = await GET(request(), params());

    expect(response.status).toBe(200);
    expect(addPlayers).toHaveBeenCalled();
  });

  it("refuses when any pools round precedes a later elimination round", async () => {
    vi.mocked(getRounds).mockResolvedValue({
      success: true,
      value: [
        { id: 2, tournament_id: TARGET, round_order: 1, type: "elimination" },
        { id: 3, tournament_id: TARGET, round_order: 2, type: "pools" },
        { id: 4, tournament_id: TARGET, round_order: 3, type: "elimination" },
      ],
    });

    const response = await GET(request(), params());

    expect(response.status).toBe(400);
    expect(addPlayers).not.toHaveBeenCalled();
  });

  it.each([
    [
      "two elimination rounds",
      [
        { id: 2, tournament_id: TARGET, round_order: 1, type: "elimination" as const },
        { id: 3, tournament_id: TARGET, round_order: 2, type: "elimination" as const },
      ],
    ],
    [
      "pools rounds followed only by pools rounds",
      [
        { id: 2, tournament_id: TARGET, round_order: 1, type: "pools" as const },
        { id: 3, tournament_id: TARGET, round_order: 2, type: "pools" as const },
      ],
    ],
  ])("seeds a tournament with %s", async (_label, rounds) => {
    vi.mocked(getRounds).mockResolvedValue({ success: true, value: rounds });

    const response = await GET(request(), params());

    expect(response.status).toBe(200);
    expect(addPlayers).toHaveBeenCalled();
  });

  it("returns 400 when the target's rounds cannot be fetched", async () => {
    vi.mocked(getRounds).mockResolvedValue({ success: false, error: "db down" });

    const response = await GET(request(), params());

    expect(response.status).toBe(400);
    expect(addPlayers).not.toHaveBeenCalled();
  });

  it("seeds an elimination-only tournament from another tournament", async () => {
    vi.mocked(getRounds).mockResolvedValue({
      success: true,
      value: [{ id: 2, tournament_id: TARGET, round_order: 1, type: "elimination" }],
    });

    const response = await GET(request(), params());

    expect(response.status).toBe(200);
    const added = vi.mocked(addPlayers).mock.calls[0][0];
    expect(added.map((p) => p?.player.tournament_id)).toEqual([TARGET, TARGET]);
  });

  it("returns 403 for non-admins", async () => {
    vi.mocked(getSession).mockResolvedValue({ success: true, value: { name: "bob", role: "user" } });

    const response = await GET(request(), params());

    expect(response.status).toBe(403);
    expect(getRounds).not.toHaveBeenCalled();
  });

  const eliminationOnly = () =>
    vi.mocked(getRounds).mockResolvedValue({
      success: true,
      value: [{ id: 2, tournament_id: TARGET, round_order: 1, type: "elimination" }],
    });

  it("returns 409 without adding players when the target is already seeded", async () => {
    eliminationOnly();
    const seeded = player("Z");
    seeded.player.bracket_seed = 1;
    vi.mocked(getTournamentPlayers).mockImplementation((id) =>
      Promise.resolve({
        success: true,
        value: id === TARGET ? [seeded] : [player("A"), player("B")],
      }),
    );

    const response = await GET(request(), params());

    expect(response.status).toBe(409);
    expect(await response.text()).toBe(ALREADY_SEEDED);
    expect(addPlayers).not.toHaveBeenCalled();
  });

  it("returns 500 when the target's players cannot be fetched", async () => {
    eliminationOnly();
    vi.mocked(getTournamentPlayers).mockImplementation((id) =>
      Promise.resolve(
        id === TARGET
          ? { success: false, error: "db down" }
          : { success: true, value: [player("A"), player("B")] },
      ),
    );

    const response = await GET(request(), params());

    expect(response.status).toBe(500);
    expect(addPlayers).not.toHaveBeenCalled();
  });

  it("ranks like seeding from pools: win %, then hit index", async () => {
    eliminationOnly();
    const bout = (p1: string, p2: string, hits1: number, hits2: number) => ({
      id: Math.random(),
      match: 1,
      player1: p1,
      player2: p2,
      player1_hits: hits1,
      player2_hits: hits2,
      tournament_id: SOURCE,
      round_id: null,
      winner: hits1 > hits2 ? p1 : p2,
      submitted_by_token: null,
      submitted_at: null,
    });
    const withBouts = (name: string, matches: Player["matches"]) => ({ ...player(name), matches });
    vi.mocked(getTournamentPlayers).mockImplementation((id) =>
      Promise.resolve({
        success: true,
        value:
          id === TARGET
            ? []
            : [
                // 1 win of 2, index 0
                withBouts("Low", [bout("Low", "X", 5, 4), bout("Low", "Y", 4, 5)]),
                // 0 wins
                withBouts("Last", [bout("Last", "X", 0, 5)]),
                // 1 win of 2, index +4
                withBouts("High", [bout("High", "X", 5, 0), bout("High", "Y", 4, 5)]),
              ],
      }),
    );

    const response = await GET(request(), params());

    expect(response.status).toBe(200);
    const added = vi.mocked(addPlayers).mock.calls[0][0];
    // seeds: [[1, bye], [3, 2]]
    expect(added.map((p) => [p.player.player_name, p.player.bracket_match, p.player.bracket_seed])).toEqual([
      ["High", 1, 1],
      ["Last", 2, 3],
      ["Low", 2, 2],
    ]);
    // The bye stays in the response as an empty slot
    const body = (await response.json()) as (Player | null)[];
    expect(body.map((p) => p?.player.player_name ?? null)).toEqual(["High", null, "Last", "Low"]);
    expect(added.every((p) => p.matches.length === 0 && p.player.tournament_id === TARGET)).toBe(true);
  });
});
