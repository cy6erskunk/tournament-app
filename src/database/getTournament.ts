import "server-only";
import { Result } from "@/types/result";
import { TOURNAMENT_NOT_FOUND } from "@/helpers/actionErrors";
import { db } from "./database";
import Tournament from "@/types/Tournament";
import { sql } from "kysely";
import { TournamentPlayersCount } from "@/types/TournamentPlayersCount";

export async function getTournament(
  name: string,
): Promise<Result<Tournament, string>> {
  try {
    const tournaments = await db
      .selectFrom("tournaments")
      .where("name", "=", name)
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

// get tournament with Date
export async function getTournamentToday(
  dateToday: Date,
): Promise<Result<Tournament, string>> {
  try {
    const tournament = await db
      .selectFrom("tournaments")
      .selectAll()
      .where("date", "=", dateToday)
      .executeTakeFirst()

    if (!tournament) {
      return { success: false, error: "No tournament found" };
    }

    return { success: true, value: tournament };
  } catch (error) {
    console.log(error);
    return { success: false, error: "Could not fetch tournament players" };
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

// get all tournaments with players for brackets seeding (any format)
export async function getTournamentsForSeeding(): Promise<
  Result<TournamentPlayersCount[], string>
> {
  try {
    const tournaments = await db
      .selectFrom("tournaments")
      .innerJoin(
        "tournament_players",
        "tournament_players.tournament_id",
        "tournaments.id",
      )
      .select([
        "tournaments.id",
        "tournaments.name",
        sql`count(tournament_players.player_name)`.as("playersCount"),
      ])
      .groupBy("tournaments.id")
      .having((eb) => eb.fn.count("tournament_players.player_name"), ">", 0)
      .limit(10)
      .orderBy("tournaments.id desc")
      .execute();

    if (!tournaments.length) {
      return { success: false, error: "No tournaments found" };
    }

    return { success: true, value: tournaments as TournamentPlayersCount[] };
  } catch (error) {
    console.log(error);
    return { success: false, error: "Could not fetch tournaments" };
  }
}
