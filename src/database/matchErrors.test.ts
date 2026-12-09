import { describe, it, expect, beforeEach, vi } from "vitest";
import { addMatch } from "./addMatch";
import { updateMatch } from "./updateMatch";
import { db } from "./database";
import { NewMatch } from "@/types/MatchTypes";

vi.mock("./database", () => ({
  db: { selectFrom: vi.fn(), insertInto: vi.fn(), updateTable: vi.fn() },
}));

// Kysely-like builder: every method chains, executeTakeFirst ends the query
function query(executeTakeFirst: () => Promise<unknown>) {
  const builder: Record<string, unknown> = new Proxy(
    {},
    {
      get: (_, prop) =>
        prop === "executeTakeFirst" ? executeTakeFirst : () => builder,
    },
  );
  return builder;
}

const form: NewMatch = {
  match: 1,
  player1: "A",
  player1_hits: 5,
  player2: "B",
  player2_hits: 3,
  winner: "A",
  tournament_id: 2,
  round_id: 1,
};

const uniqueViolation = Object.assign(new Error("duplicate key value"), {
  code: "23505",
});
const otherError = Object.assign(new Error("fk violation"), { code: "23503" });

describe("match error messages are readable by fencers and coaches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  describe("addMatch", () => {
    it("returns the saved row on success", async () => {
      const row = { id: 7, ...form };
      vi.mocked(db.insertInto).mockReturnValue(
        query(() => Promise.resolve(row)) as never,
      );
      expect(await addMatch(form)).toEqual({ success: true, value: row });
    });

    it("reports a duplicate bout in plain words, with the 23505 code", async () => {
      vi.mocked(db.insertInto).mockReturnValue(
        query(() => Promise.reject(uniqueViolation)) as never,
      );
      expect(await addMatch(form)).toEqual({
        success: false,
        error: {
          value: "These fencers already have a match in this round",
          code: 23505,
        },
      });
    });

    it("reports other database errors without internals", async () => {
      vi.mocked(db.insertInto).mockReturnValue(
        query(() => Promise.reject(otherError)) as never,
      );
      expect(await addMatch(form)).toEqual({
        success: false,
        error: { value: "The match could not be saved" },
      });
    });

    it("reports a missing returned row as not saved", async () => {
      vi.mocked(db.insertInto).mockReturnValue(
        query(() => Promise.resolve(undefined)) as never,
      );
      expect(await addMatch(form)).toEqual({
        success: false,
        error: { value: "The match could not be saved" },
      });
    });
  });

  describe("updateMatch", () => {
    beforeEach(() => {
      vi.mocked(db.selectFrom).mockReturnValue(
        query(() => Promise.resolve({ player1: "A", player2: "B" })) as never,
      );
    });

    it("returns the updated row on success", async () => {
      const row = { id: 7, ...form };
      vi.mocked(db.updateTable).mockReturnValue(
        query(() => Promise.resolve(row)) as never,
      );
      expect(await updateMatch(form)).toEqual({ success: true, value: row });
    });

    it("reports a duplicate bout in plain words, with the 23505 code", async () => {
      vi.mocked(db.updateTable).mockReturnValue(
        query(() => Promise.reject(uniqueViolation)) as never,
      );
      expect(await updateMatch(form)).toEqual({
        success: false,
        error: {
          value: "These fencers already have a match in this round",
          code: 23505,
        },
      });
    });

    it("reports other database errors without internals", async () => {
      vi.mocked(db.updateTable).mockReturnValue(
        query(() => Promise.reject(otherError)) as never,
      );
      expect(await updateMatch(form)).toEqual({
        success: false,
        error: { value: "The match could not be saved" },
      });
    });

    it("reports a bout that doesn't exist as not found", async () => {
      vi.mocked(db.updateTable).mockReturnValue(
        query(() => Promise.resolve(undefined)) as never,
      );
      expect(await updateMatch(form)).toEqual({
        success: false,
        error: { value: "The match was not found" },
      });
    });
  });
});
