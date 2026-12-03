import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { getTournamentWithId } from "./getTournament";
import { db } from "./database";
import { TOURNAMENT_NOT_FOUND } from "@/helpers/actionErrors";

vi.mock("./database", () => ({
  db: { selectFrom: vi.fn() },
}));

const mockLookup = (executeTakeFirst: ReturnType<typeof vi.fn>) => {
  const where = vi.fn().mockReturnValue({
    selectAll: vi.fn().mockReturnValue({ executeTakeFirst }),
  });
  vi.mocked(db.selectFrom).mockReturnValue({ where } as any);
  return where;
};

describe("getTournamentWithId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the tournament with the requested id", async () => {
    const tournament = { id: 7, name: "Cup", public_results: false };
    const where = mockLookup(vi.fn().mockResolvedValue(tournament));

    const result = await getTournamentWithId(7);

    expect(result).toEqual({ success: true, value: tournament });
    expect(db.selectFrom).toHaveBeenCalledWith("tournaments");
    expect(where).toHaveBeenCalledWith("id", "=", 7);
  });

  // Routes map this to 404, so it must be exactly TOURNAMENT_NOT_FOUND
  it("returns TOURNAMENT_NOT_FOUND when no row matches", async () => {
    mockLookup(vi.fn().mockResolvedValue(undefined));

    expect(await getTournamentWithId(7)).toEqual({
      success: false,
      error: TOURNAMENT_NOT_FOUND,
    });
  });

  // ...and a failed query must not look like a missing tournament (500, not 404)
  it("returns a different error when the query fails", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    mockLookup(vi.fn().mockRejectedValue(new Error("ECONNREFUSED")));

    const result = await getTournamentWithId(7);

    expect(result.success).toBe(false);
    expect(!result.success && result.error).not.toBe(TOURNAMENT_NOT_FOUND);
  });
});
