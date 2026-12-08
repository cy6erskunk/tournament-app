import "server-only";
import { db } from "@/database/database";
import { Result } from "@/types/result";
import { TournamentPlayers } from "@/types/Kysely";
import { Player } from "@/types/Player";
import { ALREADY_SEEDED } from "@/helpers/actionErrors";

// this function adds a new player to the players table
export async function newPlayer(
  name: string,
): Promise<Result<undefined, string>> {
  try {
    const user = await db
      .selectFrom("players")
      .select("player_name")
      .where((eb) =>
        eb(eb.fn("lower", ["player_name"]), "=", name.toLowerCase()),
      )
      .executeTakeFirst();

    if (user) {
      return {
        success: false,
        error: "Player already exists in players table",
      };
    }

    const result = await db
      .insertInto("players")
      .values({
        player_name: name.toString(),
      })
      .executeTakeFirst();
    console.log(result);

    if (!result) {
      return { success: false, error: "Error adding player" };
    }
    return { success: true, value: undefined };
  } catch (error) {
    return { success: false, error: "Error adding player" };
  }
}

// this function adds an existing player from the players table to the tournament_players table
export async function addPlayer(
  name: string,
  tournamentId: number,
  bracketMatch: number | null = null,
  bracketSeed: number | null = null,
  poolId: number | null = null,
): Promise<Result<Player, string>> {
  try {
    const user = await db
      .selectFrom("players")
      .select("player_name")
      .where((eb) =>
        eb(eb.fn("lower", ["player_name"]), "=", name.toLowerCase()),
      )
      .executeTakeFirst();

    if (!user) {
      return {
        success: false,
        error: "No player found in players table",
      };
    }

    const result = await db
      .insertInto("tournament_players")
      .values({
        player_name: user.player_name,
        tournament_id: tournamentId,
        bracket_match: bracketMatch,
        bracket_seed: bracketSeed,
        pool_id: poolId,
      })
      .returningAll()
      .executeTakeFirst();

    if (!result) {
      return { success: false, error: "Error adding player to tournament" };
    }

    const player: Player = {
      player: result,
      matches: [],
    };

    return { success: true, value: player };
  } catch (error) {
    return {
      success: false,
      error: "Error adding player to tournament (catch)",
    };
  }
}

class AlreadySeeded extends Error {}

/**
 * Seeds a tournament's bracket: writes `bracket_match`/`bracket_seed` for the
 * given players and clears them for every other player in the tournament, in
 * one transaction. Refuses with `ALREADY_SEEDED` if any player already has a
 * seed; the tournament's rows are locked first, so two concurrent requests
 * can't both seed.
 */
export async function updatePlayersBracketSeeding(
  tournamentId: number,
  players: Player[],
): Promise<Result<number, string>> {
  const toUpdate = players.filter((p) => p.player.bracket_match !== null);
  if (!toUpdate.length) return { success: true, value: 0 };

  try {
    await db.transaction().execute(async (trx) => {
      const current = await trx
        .selectFrom("tournament_players")
        .select("bracket_seed")
        .where("tournament_id", "=", tournamentId)
        .forUpdate()
        .execute();
      if (current.some((row) => row.bracket_seed !== null)) {
        throw new AlreadySeeded();
      }

      await trx
        .updateTable("tournament_players")
        .set({ bracket_match: null, bracket_seed: null })
        .where("tournament_id", "=", tournamentId)
        .execute();

      for (const player of toUpdate) {
        await trx
          .updateTable("tournament_players")
          .set({
            bracket_match: player.player.bracket_match,
            bracket_seed: player.player.bracket_seed,
          })
          .where("player_name", "=", player.player.player_name)
          .where("tournament_id", "=", tournamentId)
          .execute();
      }
    });
    return { success: true, value: toUpdate.length };
  } catch (error) {
    if (error instanceof AlreadySeeded) {
      return { success: false, error: ALREADY_SEEDED };
    }
    return { success: false, error: "Error updating player bracket seeding" };
  }
}

export async function addPlayers(
  players: Player[],
): Promise<Result<number, string>> {
  const data = players
    .filter((player) => player)
    .map((player) => {
      return {
        player_name: player.player.player_name,
        tournament_id: player.player.tournament_id,
        bracket_match: player.player.bracket_match,
        bracket_seed: player.player.bracket_seed,
      };
    });

  try {
    const res = await db
      .insertInto("tournament_players")
      .values(data)
      .executeTakeFirst();

    console.log(res);
    const count = Number(res.numInsertedOrUpdatedRows);
    if (!count) {
      return { success: false, error: "Error adding players to tournament" };
    }

    return { success: true, value: count };
  } catch (error) {
    console.log(error);
    return {
      success: false,
      error: "Error adding players to tournament (catch)",
    };
  }
}
