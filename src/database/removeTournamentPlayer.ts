import "server-only";
import { Result } from "@/types/result";
import { PLAYER_NOT_IN_TOURNAMENT } from "@/helpers/actionErrors";
import { db } from "./database";

export async function removeTournamentPlayer(
  tournamentId: number,
  playerName: string,
): Promise<Result<string, string>> {
  try {
    const res = await db
      .deleteFrom("tournament_players")
      .where("tournament_id", "=", tournamentId)
      .where("player_name", "=", playerName)
      .executeTakeFirst();

    const count = Number(res.numDeletedRows)
    if (!count) {
      return { success: false, error: PLAYER_NOT_IN_TOURNAMENT };
    }
  } catch (error) {
    console.log(error);
    return { success: false, error: "Error deleting player" };
  }

  return { success: true, value: "Succesfully deleted player" };
}
