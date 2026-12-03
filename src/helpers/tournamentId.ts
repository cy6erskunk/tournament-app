import { z } from "zod";

// Tournament ids are Postgres int4 serials
export const tournamentIdSchema = z.int32().positive();

// Parses a tournament id from a URL segment. Only plain digits are accepted,
// so "1.5", "-1", "0x10" or "1e3" are rejected instead of coerced.
export function parseTournamentIdParam(raw: string): number | null {
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const id = Number(raw);
  return tournamentIdSchema.safeParse(id).success ? id : null;
}
