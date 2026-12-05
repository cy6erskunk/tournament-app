import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET } from "./route";
import { getRounds } from "@/database/getRounds";
import { getTournamentPlayers } from "@/database/getTournamentPlayers";
import { addPlayers } from "@/database/newPlayer";
import { getSession } from "@/helpers/getsession";
import type { Player } from "@/types/Player";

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
});
