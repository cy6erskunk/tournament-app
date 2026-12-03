import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET } from "./route";
import { getRounds } from "@/database/getRounds";
import { requireTournamentAccess } from "@/helpers/authorization";
import { TOURNAMENT_NOT_FOUND, UNAUTHORIZED } from "@/helpers/actionErrors";

vi.mock("@/database/getRounds", () => ({
  getRounds: vi.fn(),
  createRoundNext: vi.fn(),
  deleteRound: vi.fn(),
}));

vi.mock("@/helpers/getsession", () => ({
  getSession: vi.fn(),
}));

vi.mock("@/helpers/authorization", () => ({
  requireTournamentAccess: vi.fn(),
}));

const makeParams = (tournamentId: string) => ({
  params: Promise.resolve({ tournamentId }),
});
const request = () => new Request("http://localhost/api/tournament/7/rounds");

describe("GET /api/tournament/[tournamentId]/rounds", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireTournamentAccess).mockResolvedValue({
      success: true,
      value: { id: 7, name: "Cup", public_results: true } as any,
    });
  });

  it("returns rounds when the caller can view the tournament", async () => {
    const rounds = [
      { id: 1, tournament_id: 7, round_order: 1, type: "pools" as const },
    ];
    vi.mocked(getRounds).mockResolvedValue({ success: true, value: rounds });

    const response = await GET(request(), makeParams("7"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(rounds);
    expect(requireTournamentAccess).toHaveBeenCalledWith(7);
    expect(getRounds).toHaveBeenCalledWith(7);
  });

  it("returns 403 without access to the tournament", async () => {
    vi.mocked(requireTournamentAccess).mockResolvedValue({
      success: false,
      error: UNAUTHORIZED,
    });

    const response = await GET(request(), makeParams("7"));

    expect(response.status).toBe(403);
    expect(getRounds).not.toHaveBeenCalled();
  });

  it("returns 404 when a logged-in user asks for a missing tournament", async () => {
    vi.mocked(requireTournamentAccess).mockResolvedValue({
      success: false,
      error: TOURNAMENT_NOT_FOUND,
    });

    const response = await GET(request(), makeParams("7"));

    expect(response.status).toBe(404);
    expect(getRounds).not.toHaveBeenCalled();
  });

  it("returns 500 when the tournament lookup itself fails", async () => {
    vi.mocked(requireTournamentAccess).mockResolvedValue({
      success: false,
      error: "Error fetching tournaments",
    });

    const response = await GET(request(), makeParams("7"));

    expect(response.status).toBe(500);
    expect(getRounds).not.toHaveBeenCalled();
  });

  it.each(["abc", "1.5", "-1", "0x10", "1e3", " 7", "2147483648"])(
    "returns 400 for invalid tournament id %j",
    async (id) => {
      const response = await GET(request(), makeParams(id));

      expect(response.status).toBe(400);
      expect(requireTournamentAccess).not.toHaveBeenCalled();
    },
  );
});
