import { z } from "zod";

// Tournament, pool and round ids are Postgres int4 serials
export const idSchema = z.int32().positive();
export const tournamentIdSchema = idSchema;

// Parses an id from a URL segment. Only canonical decimal digits are accepted
// (no leading zeros), so "1.5", "-1", "0x10", "1e3" or "007" are rejected
// instead of coerced or aliased.
export function parseIdParam(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw)) {
    return null;
  }
  const id = Number(raw);
  return idSchema.safeParse(id).success ? id : null;
}

export const parseTournamentIdParam = parseIdParam;

// Checks a tournament id sent in a JSON body: a positive int4, not a string,
// fraction or out-of-range number
export function isTournamentId(value: unknown): value is number {
  return tournamentIdSchema.safeParse(value).success;
}
