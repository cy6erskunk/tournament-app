import "server-only";
import { Result } from "@/types/result";
import { TOURNAMENT_NOT_FOUND } from "@/helpers/actionErrors";
import { db } from "./database";
import Tournament from "@/types/Tournament";

export async function getTournamentWithId(
  id: number,
): Promise<Result<Tournament, string>> {
  try {
    const tournaments = await db
      .selectFrom("tournaments")
      .where("id", "=", id)
      .selectAll()
      .executeTakeFirst()

    if (!tournaments) {
      return { success: false, error: TOURNAMENT_NOT_FOUND };
    }

    return { success: true, value: tournaments };
  } catch (error) {
    console.log(error);
    return { success: false, error: "Error fetching tournaments" };
  }
}

// get recent tournaments
export async function getRecentTournaments(getOffset: number): Promise<
  Result<Tournament[], string>
> {
  try {
    const tournaments = await db
      .selectFrom("tournaments")
      .selectAll()
      .orderBy("id desc")
      .offset(getOffset)
      .limit(20)
      .execute();

    if (!tournaments.length) {
      return { success: false, error: "No tournaments found" };
    }

    return { success: true, value: tournaments };
  } catch (error) {
    console.log(error);
    return { success: false, error: "Could not fetch tournaments" };
  }
}
