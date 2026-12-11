import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "./route";
import { removeTournamentPlayer } from "@/database/removeTournamentPlayer";
import { getSession } from "@/helpers/getsession";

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

  it("returns 404 when the player isn't in the tournament", async () => {
    vi.mocked(removeTournamentPlayer).mockResolvedValue({
      success: false,
      error: "No players deleted",
    });

    const response = await POST(request());

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("No players deleted");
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
