import { describe, it, expect, vi, beforeEach } from "vitest";
import { INVALID_ID_PARAMS } from "@/helpers/__tests__/invalidIds";
import { POST } from "./route";
import { getTournamentWithId } from "@/database/getTournament";
import { newPlayer, addPlayer } from "@/database/newPlayer";
import { getSession } from "@/helpers/getsession";
import { TOURNAMENT_NOT_FOUND } from "@/helpers/actionErrors";

vi.mock("@/database/getTournament", () => ({
  getTournamentWithId: vi.fn(),
}));

vi.mock("@/database/newPlayer", () => ({
  newPlayer: vi.fn(),
  addPlayer: vi.fn(),
}));

vi.mock("@/helpers/getsession", () => ({
  getSession: vi.fn(),
}));

const request = () =>
  new Request("http://localhost/api/tournament/7/players/bulk", {
    method: "POST",
    body: JSON.stringify({ names: ["Alice"] }),
  });
const makeParams = (tournamentId: string) => ({
  params: Promise.resolve({ tournamentId }),
});

describe("POST /api/tournament/[tournamentId]/players/bulk", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue({
      success: true,
      value: { name: "admin", role: "admin" },
    });
  });

  it("adds players to a valid tournament id", async () => {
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
    expect(addPlayer).toHaveBeenCalledWith("Alice", 7);
  });

  it("lists the players that couldn't be added", async () => {
    vi.mocked(getTournamentWithId).mockResolvedValue({
      success: true,
      value: { id: 7 } as any,
    });
    vi.mocked(newPlayer).mockResolvedValue({ success: true } as any);
    vi.mocked(addPlayer).mockResolvedValue({ success: false } as any);

    const response = await POST(request(), makeParams("7"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ added: [], errors: ["Alice"] });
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

  it("returns 401 for an anonymous request", async () => {
    vi.mocked(getSession).mockResolvedValue({ success: false } as any);

    const response = await POST(request(), makeParams("7"));

    expect(response.status).toBe(401);
    expect(getTournamentWithId).not.toHaveBeenCalled();
    expect(addPlayer).not.toHaveBeenCalled();
  });

  it("returns 403 for a non-admin user", async () => {
    vi.mocked(getSession).mockResolvedValue({
      success: true,
      value: { name: "user", role: "user" },
    });

    const response = await POST(request(), makeParams("7"));

    expect(response.status).toBe(403);
    expect(getTournamentWithId).not.toHaveBeenCalled();
    expect(addPlayer).not.toHaveBeenCalled();
  });

  it.each(INVALID_ID_PARAMS)(
    "returns 400 for invalid tournament id %j",
    async (id) => {
      const response = await POST(request(), makeParams(id));

      expect(response.status).toBe(400);
      expect(await response.text()).toBe("Invalid tournament id");
      expect(getTournamentWithId).not.toHaveBeenCalled();
      expect(newPlayer).not.toHaveBeenCalled();
      expect(addPlayer).not.toHaveBeenCalled();
    },
  );
});
