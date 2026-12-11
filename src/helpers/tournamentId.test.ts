import { describe, it, expect } from "vitest";
import { isTournamentId, parseIdParam, parseTournamentIdParam } from "./tournamentId";

describe("parseTournamentIdParam", () => {
  it("is parseIdParam", () => {
    expect(parseTournamentIdParam).toBe(parseIdParam);
  });
});

describe("parseIdParam", () => {
  it.each([
    ["1", 1],
    ["7", 7],
    ["10", 10],
    ["2147483647", 2147483647],
  ])("accepts %j", (raw, id) => {
    expect(parseIdParam(raw)).toBe(id);
  });

  it.each([
    "",
    "0",
    "00",
    "007",
    "01",
    "-1",
    "+7",
    "1.5",
    "0x10",
    "1e3",
    " 7",
    "7 ",
    "7\n",
    "abc",
    "١",
    "2147483648",
  ])("rejects %j", (raw) => {
    expect(parseIdParam(raw)).toBeNull();
  });
});

describe("isTournamentId", () => {
  it.each([1, 7, 2147483647])("accepts %j", (value) => {
    expect(isTournamentId(value)).toBe(true);
  });

  it.each([0, -1, 1.5, 2147483648, NaN, Infinity, "7", null, undefined, true, {}])(
    "rejects %j",
    (value) => {
      expect(isTournamentId(value)).toBe(false);
    },
  );
});
