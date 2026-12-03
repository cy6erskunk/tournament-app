import { describe, it, expect } from "vitest";
import { parseTournamentIdParam } from "./tournamentId";

describe("parseTournamentIdParam", () => {
  it.each([
    ["1", 1],
    ["7", 7],
    ["2147483647", 2147483647],
  ])("accepts %j", (raw, id) => {
    expect(parseTournamentIdParam(raw)).toBe(id);
  });

  it.each(["", "0", "-1", "1.5", "0x10", "1e3", " 7", "7 ", "abc", "2147483648"])(
    "rejects %j",
    (raw) => {
      expect(parseTournamentIdParam(raw)).toBeNull();
    },
  );
});
