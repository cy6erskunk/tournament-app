import { describe, it, expect, beforeEach, vi } from "vitest";
import { removeTournamentPlayer } from "./removeTournamentPlayer";
import { db } from "./database";
import { PLAYER_NOT_IN_TOURNAMENT } from "@/helpers/actionErrors";

vi.mock("./database", () => ({
  db: { deleteFrom: vi.fn() },
}));

const mockDelete = (executeTakeFirst: ReturnType<typeof vi.fn>) => {
  const where2 = vi.fn().mockReturnValue({ executeTakeFirst });
  const where1 = vi.fn().mockReturnValue({ where: where2 });
  vi.mocked(db.deleteFrom).mockReturnValue({ where: where1 } as any);
  return { where1, where2 };
};

describe("removeTournamentPlayer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("deletes the player's entry in the tournament", async () => {
    const { where1, where2 } = mockDelete(
      vi.fn().mockResolvedValue({ numDeletedRows: BigInt(1) }),
    );

    const result = await removeTournamentPlayer(7, "Alice");

    expect(result).toEqual({ success: true, value: "Succesfully deleted player" });
    expect(db.deleteFrom).toHaveBeenCalledWith("tournament_players");
    expect(where1).toHaveBeenCalledWith("tournament_id", "=", 7);
    expect(where2).toHaveBeenCalledWith("player_name", "=", "Alice");
  });

  // The removeplayer route maps this to 404, so it must be exactly
  // PLAYER_NOT_IN_TOURNAMENT
  it("returns PLAYER_NOT_IN_TOURNAMENT when no row was deleted", async () => {
    mockDelete(vi.fn().mockResolvedValue({ numDeletedRows: BigInt(0) }));

    const result = await removeTournamentPlayer(7, "Alice");

    expect(result).toEqual({ success: false, error: PLAYER_NOT_IN_TOURNAMENT });
  });

  it("returns a different error when the delete fails", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    mockDelete(vi.fn().mockRejectedValue(new Error("db down")));

    const result = await removeTournamentPlayer(7, "Alice");

    expect(result).toEqual({ success: false, error: "Error deleting player" });
  });
});
