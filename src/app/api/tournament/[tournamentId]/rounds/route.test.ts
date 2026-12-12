import { describe, it, expect, vi, beforeEach } from "vitest";
import { INVALID_ID_PARAMS } from "@/helpers/__tests__/invalidIds";
import { GET, POST, DELETE } from "./route";
import { getRounds, createRoundNext, deleteRound } from "@/database/getRounds";
import { getSession } from "@/helpers/getsession";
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

  it.each(["abc", ...INVALID_ID_PARAMS])(
    "returns 400 for invalid tournament id %j",
    async (id) => {
      const response = await GET(request(), makeParams(id));

      expect(response.status).toBe(400);
      expect(await response.text()).toBe("Invalid tournament ID");
      expect(requireTournamentAccess).not.toHaveBeenCalled();
      expect(getRounds).not.toHaveBeenCalled();
    },
  );
});

describe("POST/DELETE /api/tournament/[tournamentId]/rounds", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue({
      success: true,
      value: { name: "admin", role: "admin" },
    });
  });

  const jsonRequest = (method: string, body: object) =>
    new Request("http://localhost/api/tournament/7/rounds", {
      method,
      body: JSON.stringify(body),
    });

  it("POST creates a round for a valid tournament id", async () => {
    vi.mocked(createRoundNext).mockResolvedValue({
      success: true,
      value: { id: 3 } as any,
    });

    const response = await POST(
      jsonRequest("POST", { type: "pools" }),
      makeParams("7"),
    );

    expect(response.status).toBe(200);
    expect(createRoundNext).toHaveBeenCalledWith(7, "pools");
  });

  it("DELETE deletes a round for a valid tournament id", async () => {
    vi.mocked(getRounds).mockResolvedValue({
      success: true,
      value: [{ id: 1 }] as any,
    });
    vi.mocked(deleteRound).mockResolvedValue({ success: true } as any);

    const response = await DELETE(
      jsonRequest("DELETE", { roundId: 1 }),
      makeParams("7"),
    );

    expect(response.status).toBe(200);
    expect(getRounds).toHaveBeenCalledWith(7);
    expect(deleteRound).toHaveBeenCalledWith(1, 7);
  });

  it.each(INVALID_ID_PARAMS)(
    "POST returns 400 for invalid tournament id %j",
    async (id) => {
      const response = await POST(
        jsonRequest("POST", { type: "pools" }),
        makeParams(id),
      );

      expect(response.status).toBe(400);
      expect(await response.text()).toBe("Invalid tournament ID");
      expect(createRoundNext).not.toHaveBeenCalled();
    },
  );

  it.each(INVALID_ID_PARAMS)(
    "DELETE returns 400 for invalid tournament id %j",
    async (id) => {
      const response = await DELETE(
        jsonRequest("DELETE", { roundId: 1 }),
        makeParams(id),
      );

      expect(response.status).toBe(400);
      expect(await response.text()).toBe("Invalid tournament ID");
      expect(getRounds).not.toHaveBeenCalled();
      expect(deleteRound).not.toHaveBeenCalled();
    },
  );
});
