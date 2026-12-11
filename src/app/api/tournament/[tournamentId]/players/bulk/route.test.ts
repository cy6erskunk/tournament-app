import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "./route";
import { getTournamentWithId } from "@/database/getTournament";
import { addPlayer, newPlayer } from "@/database/newPlayer";
import { getSession } from "@/helpers/getsession";
import { TOURNAMENT_NOT_FOUND } from "@/helpers/actionErrors";

vi.mock("@/database/getTournament", () => ({
  getTournamentWithId: vi.fn(),
}));

vi.mock("@/database/newPlayer", () => ({
  addPlayer: vi.fn(),
  newPlayer: vi.fn(),
}));

vi.mock("@/helpers/getsession", () => ({
  getSession: vi.fn(),
}));

const makeParams = (tournamentId: string) => ({
  params: Promise.resolve({ tournamentId }),
});
const request = () =>
  new Request("http://localhost/api/tournament/7/players/bulk", {
    method: "POST",
    body: JSON.stringify({ names: ["Alice"] }),
  });

describe("POST /api/tournament/[tournamentId]/players/bulk", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue({
      success: true,
      value: { role: "admin" },
    } as any);
  });

  it("adds the players when the tournament exists", async () => {
    vi.mocked(getTournamentWithId).mockResolvedValue({
      success: true,
      value: { id: 7 } as any,
    });
    vi.mocked(newPlayer).mockResolvedValue({ success: true } as any);
    vi.mocked(addPlayer).mockResolvedValue({ success: true } as any);

    const response = await POST(request(), makeParams("7"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ added: ["Alice"], errors: [] });
    expect(getTournamentWithId).toHaveBeenCalledWith(7);
  });

  it("returns 404 when the tournament doesn't exist", async () => {
    vi.mocked(getTournamentWithId).mockResolvedValue({
      success: false,
      error: TOURNAMENT_NOT_FOUND,
    });

    const response = await POST(request(), makeParams("7"));

    expect(response.status).toBe(404);
    expect(await response.text()).toBe(TOURNAMENT_NOT_FOUND);
    expect(newPlayer).not.toHaveBeenCalled();
    expect(addPlayer).not.toHaveBeenCalled();
  });

  it("returns 500 when the tournament lookup fails", async () => {
    vi.mocked(getTournamentWithId).mockResolvedValue({
      success: false,
      error: "Error fetching tournaments",
    });

    const response = await POST(request(), makeParams("7"));

    expect(response.status).toBe(500);
    expect(await response.text()).toBe("Error fetching tournaments");
    expect(newPlayer).not.toHaveBeenCalled();
    expect(addPlayer).not.toHaveBeenCalled();
  });
});
