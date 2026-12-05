import "server-only";
import { Result } from "@/types/result";
import { db } from "./database";

/** Marks a fencer as withdrawn from a tournament, or reinstates them. */
export async function setPlayerWithdrawn(
  tournamentId: number,
  playerName: string,
  withdrawn: boolean,
): Promise<Result<boolean, string>> {
  try {
    const res = await db
      .updateTable("tournament_players")
      .set({ withdrawn })
      .where("tournament_id", "=", tournamentId)
      .where("player_name", "=", playerName)
      .executeTakeFirst();

    if (!Number(res.numUpdatedRows)) {
      return { success: false, error: "Player not found in tournament" };
    }
    return { success: true, value: withdrawn };
  } catch {
    return { success: false, error: "Error updating player" };
  }
}

/** Names among `playerNames` that are withdrawn from the tournament. */
export async function getWithdrawnPlayers(
  tournamentId: number,
  playerNames: string[],
): Promise<Result<string[], string>> {
  if (!playerNames.length) return { success: true, value: [] };
  try {
    const rows = await db
      .selectFrom("tournament_players")
      .select("player_name")
      .where("tournament_id", "=", tournamentId)
      .where("player_name", "in", playerNames)
      .where("withdrawn", "=", true)
      .execute();
    return { success: true, value: rows.map((r) => r.player_name) };
  } catch {
    return { success: false, error: "Error checking withdrawn players" };
  }
}
