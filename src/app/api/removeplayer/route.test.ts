import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "./route";
import { removeTournamentPlayer } from "@/database/removeTournamentPlayer";
import { getSession } from "@/helpers/getsession";
import { PLAYER_NOT_IN_TOURNAMENT } from "@/helpers/actionErrors";

vi.mock("@/database/removeTournamentPlayer", () => ({
  removeTournamentPlayer: vi.fn(),
}));

vi.mock("@/helpers/getsession", () => ({
  getSession: vi.fn(),
}));

const request = () =>
  new Request("http://localhost/api/removeplayer", {
    method: "POST",
    body: JSON.stringify({ name: "Alice", tournamentId: 7 }),
  });

describe("POST /api/removeplayer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue({
      success: true,
      value: { role: "admin" },
    } as any);
  });

  it("removes the player", async () => {
    vi.mocked(removeTournamentPlayer).mockResolvedValue({
      success: true,
      value: "Succesfully deleted player",
    });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(removeTournamentPlayer).toHaveBeenCalledWith(7, "Alice");
  });

  it("returns 403 for an anonymous request", async () => {
    vi.mocked(getSession).mockResolvedValue({ success: false } as any);

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(removeTournamentPlayer).not.toHaveBeenCalled();
  });

  it("returns 403 for a non-admin user", async () => {
    vi.mocked(getSession).mockResolvedValue({
      success: true,
      value: { role: "user" },
    } as any);

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(removeTournamentPlayer).not.toHaveBeenCalled();
  });

  it("returns 400 for a body that isn't JSON", async () => {
    const response = await POST(
      new Request("http://localhost/api/removeplayer", {
        method: "POST",
        body: "not json",
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.text()).toBe("Error removing player");
    expect(removeTournamentPlayer).not.toHaveBeenCalled();
  });

  it("rejects a missing player name", async () => {
    const response = await POST(
      new Request("http://localhost/api/removeplayer", {
        method: "POST",
        body: JSON.stringify({ tournamentId: 7 }),
      }),
    );

    expect(response.status).toBe(500);
    expect(await response.text()).toBe("Name must be set");
    expect(removeTournamentPlayer).not.toHaveBeenCalled();
  });

  it("returns 404 when the player isn't in the tournament", async () => {
    vi.mocked(removeTournamentPlayer).mockResolvedValue({
      success: false,
      error: PLAYER_NOT_IN_TOURNAMENT,
    });

    const response = await POST(request());

    expect(response.status).toBe(404);
    expect(await response.text()).toBe(PLAYER_NOT_IN_TOURNAMENT);
  });

  it("returns 500 when the delete fails", async () => {
    vi.mocked(removeTournamentPlayer).mockResolvedValue({
      success: false,
      error: "Error deleting player",
    });

    const response = await POST(request());

    expect(response.status).toBe(500);
    expect(await response.text()).toBe("Error deleting player");
  });
});
