import { describe, it, expect, vi, beforeEach } from "vitest";
import { getWithdrawnPlayers, setPlayerWithdrawn } from "./setPlayerWithdrawn";
import { db } from "./database";

vi.mock("./database", () => ({
  db: { updateTable: vi.fn(), selectFrom: vi.fn() },
}));

function updateChain(result: unknown) {
  const executeTakeFirst =
    result instanceof Error
      ? vi.fn().mockRejectedValue(result)
      : vi.fn().mockResolvedValue(result);
  const where2 = vi.fn().mockReturnValue({ executeTakeFirst });
  const where1 = vi.fn().mockReturnValue({ where: where2 });
  const set = vi.fn().mockReturnValue({ where: where1 });
  vi.mocked(db.updateTable).mockReturnValue({ set } as any);
  return { set, where1, where2 };
}

function selectChain(result: unknown) {
  const execute =
    result instanceof Error ? vi.fn().mockRejectedValue(result) : vi.fn().mockResolvedValue(result);
  const where3 = vi.fn().mockReturnValue({ execute });
  const where2 = vi.fn().mockReturnValue({ where: where3 });
  const where1 = vi.fn().mockReturnValue({ where: where2 });
  const select = vi.fn().mockReturnValue({ where: where1 });
  vi.mocked(db.selectFrom).mockReturnValue({ select } as any);
  return { select, where1, where2, where3 };
}

describe("setPlayerWithdrawn", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sets the flag on the fencer's entry in that tournament", async () => {
    const chain = updateChain({ numUpdatedRows: BigInt(1) });

    expect(await setPlayerWithdrawn(7, "Alice", true)).toEqual({ success: true, value: true });
    expect(db.updateTable).toHaveBeenCalledWith("tournament_players");
    expect(chain.set).toHaveBeenCalledWith({ withdrawn: true });
    expect(chain.where1).toHaveBeenCalledWith("tournament_id", "=", 7);
    expect(chain.where2).toHaveBeenCalledWith("player_name", "=", "Alice");
  });

  it("can reinstate a fencer", async () => {
    const chain = updateChain({ numUpdatedRows: BigInt(1) });

    expect(await setPlayerWithdrawn(7, "Alice", false)).toEqual({ success: true, value: false });
    expect(chain.set).toHaveBeenCalledWith({ withdrawn: false });
  });

  it("fails when the fencer isn't in the tournament", async () => {
    updateChain({ numUpdatedRows: BigInt(0) });

    expect((await setPlayerWithdrawn(7, "Nobody", true)).success).toBe(false);
  });

  it("fails when the database throws", async () => {
    updateChain(new Error("db down"));

    expect((await setPlayerWithdrawn(7, "Alice", true)).success).toBe(false);
  });
});

describe("getWithdrawnPlayers", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the withdrawn names among those asked for", async () => {
    const chain = selectChain([{ player_name: "Bob" }]);

    expect(await getWithdrawnPlayers(7, ["Alice", "Bob"])).toEqual({ success: true, value: ["Bob"] });
    expect(db.selectFrom).toHaveBeenCalledWith("tournament_players");
    expect(chain.where1).toHaveBeenCalledWith("tournament_id", "=", 7);
    expect(chain.where2).toHaveBeenCalledWith("player_name", "in", ["Alice", "Bob"]);
    expect(chain.where3).toHaveBeenCalledWith("withdrawn", "=", true);
  });

  it("skips the query for an empty list", async () => {
    expect(await getWithdrawnPlayers(7, [])).toEqual({ success: true, value: [] });
    expect(db.selectFrom).not.toHaveBeenCalled();
  });

  it("fails when the database throws", async () => {
    selectChain(new Error("db down"));

    expect((await getWithdrawnPlayers(7, ["Alice"])).success).toBe(false);
  });
});
