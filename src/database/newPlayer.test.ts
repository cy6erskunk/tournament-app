import { describe, it, expect, vi, beforeEach } from "vitest";
import { updatePlayersBracketSeeding } from "./newPlayer";
import { db } from "./database";
import type { Player } from "@/types/Player";
import { ALREADY_SEEDED } from "@/helpers/actionErrors";

vi.mock("./database", () => ({
  db: {
    selectFrom: vi.fn(),
    insertInto: vi.fn(),
    updateTable: vi.fn(),
    transaction: vi.fn(),
  },
}));

function makePlayer(name: string, bracketMatch: number, bracketSeed: number): Player {
  return {
    player: {
      player_name: name,
      tournament_id: 1,
      bracket_match: bracketMatch,
      bracket_seed: bracketSeed,
      pool_id: null,
      withdrawn: false,
    },
    matches: [],
  };
}

// Records the transaction's queries: each `updateTable` chain as
// { set, where: [...] }, and the locking select's filters
function makeTrx(currentSeeds: (number | null)[] = []) {
  const updates: { set: unknown; where: unknown[][] }[] = [];
  const select = { where: [] as unknown[][], forUpdate: false };
  const selectChain = {
    select: vi.fn(() => selectChain),
    where: vi.fn((...args: unknown[]) => {
      select.where.push(args);
      return selectChain;
    }),
    forUpdate: vi.fn(() => {
      select.forUpdate = true;
      return selectChain;
    }),
    execute: vi.fn(() =>
      Promise.resolve(currentSeeds.map((bracket_seed) => ({ bracket_seed }))),
    ),
  };
  const trx = {
    selectFrom: vi.fn(() => selectChain),
    updateTable: vi.fn((_table: string) => {
      const update = { set: undefined as unknown, where: [] as unknown[][] };
      updates.push(update);
      const chain = {
        set: vi.fn((values: unknown) => {
          update.set = values;
          return chain;
        }),
        where: vi.fn((...args: unknown[]) => {
          update.where.push(args);
          return chain;
        }),
        execute: vi.fn(() => Promise.resolve(undefined)),
      };
      return chain;
    }),
  };
  vi.mocked(db.transaction).mockReturnValue({
    execute: vi.fn((cb: (t: typeof trx) => Promise<void>) => cb(trx)),
  } as never);
  return { trx, updates, select };
}

describe("updatePlayersBracketSeeding", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("locks the tournament's rows, clears every bracket field, then writes the seeds", async () => {
    const { trx, updates, select } = makeTrx([null, null, null]);

    const players = [makePlayer("Alice", 1, 1), makePlayer("Bob", 1, 2)];
    const result = await updatePlayersBracketSeeding(1, players);

    expect(result).toEqual({ success: true, value: 2 });
    expect(trx.selectFrom).toHaveBeenCalledWith("tournament_players");
    expect(select).toEqual({ where: [["tournament_id", "=", 1]], forUpdate: true });
    expect(trx.updateTable).toHaveBeenCalledTimes(3);
    expect(trx.updateTable.mock.calls.every(([table]) => table === "tournament_players")).toBe(true);
    expect(updates).toEqual([
      { set: { bracket_match: null, bracket_seed: null }, where: [["tournament_id", "=", 1]] },
      {
        set: { bracket_match: 1, bracket_seed: 1 },
        where: [["player_name", "=", "Alice"], ["tournament_id", "=", 1]],
      },
      {
        set: { bracket_match: 1, bracket_seed: 2 },
        where: [["player_name", "=", "Bob"], ["tournament_id", "=", 1]],
      },
    ]);
  });

  it("uses the given tournament id, not the players' own", async () => {
    const { updates, select } = makeTrx();

    await updatePlayersBracketSeeding(9, [makePlayer("Alice", 1, 1)]);

    expect(select.where).toEqual([["tournament_id", "=", 9]]);
    expect(updates.map((u) => u.where.at(-1))).toEqual([
      ["tournament_id", "=", 9],
      ["tournament_id", "=", 9],
    ]);
  });

  it("refuses without writing when a player is already seeded", async () => {
    const { trx } = makeTrx([null, 3]);

    const result = await updatePlayersBracketSeeding(1, [makePlayer("Alice", 1, 1)]);

    expect(result).toEqual({ success: false, error: ALREADY_SEEDED });
    expect(trx.updateTable).not.toHaveBeenCalled();
  });

  it("returns success with 0 when player list is empty", async () => {
    const result = await updatePlayersBracketSeeding(1, []);
    expect(result.success).toBe(true);
    if (result.success) expect(result.value).toBe(0);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("skips players with null bracket_match", async () => {
    const { updates } = makeTrx();

    const players = [
      makePlayer("Alice", 1, 1),
      { ...makePlayer("Bob", 1, 2), player: { ...makePlayer("Bob", 1, 2).player, bracket_match: null } },
    ];
    const result = await updatePlayersBracketSeeding(1, players);

    expect(result).toEqual({ success: true, value: 1 });
    expect(updates).toHaveLength(2);
    expect(updates[1].where[0]).toEqual(["player_name", "=", "Alice"]);
  });

  it("returns failure when the transaction throws", async () => {
    vi.mocked(db.transaction).mockReturnValue({
      execute: vi.fn().mockRejectedValue(new Error("DB error")),
    } as never);

    const players = [makePlayer("Alice", 1, 1)];
    const result = await updatePlayersBracketSeeding(1, players);

    expect(result).toEqual({ success: false, error: "Error updating player bracket seeding" });
  });
});
