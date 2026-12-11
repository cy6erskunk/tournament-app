import { getTournamentWithId } from "@/database/getTournament";
import { addPlayer } from "@/database/newPlayer";
import { getSession } from "@/helpers/getsession";
import { jsonParser } from "@/helpers/jsonParser";
import { isTournamentId } from "@/helpers/tournamentId";
import { TOURNAMENT_NOT_FOUND } from "@/helpers/actionErrors";

type PlayerData = {
  name: string;
  tournamentId: number;
  poolId?: number | null;
};

export async function POST(request: Request) {
  const json = await request.text();
  const data = jsonParser<PlayerData>(json);

  const token = await getSession();
  if (!token.success) {
    return new Response(`Unauthorized access`, {
      status: 401,
    });
  }

  if (token.value.role !== "admin") {
    return new Response(`Unauthorized access`, {
      status: 403,
    });
  }

  if (!data.success) {
    return new Response("Invalid request body", {
      status: 400,
    });
  }

  if (!data.value.name) {
    return new Response("Name must be set", {
      status: 400,
    });
  }

  if (!isTournamentId(data.value.tournamentId)) {
    return new Response("Invalid tournament ID", { status: 400 });
  }

  // get tournament id for matches table
  const tournamentResult = await getTournamentWithId(data.value.tournamentId);

  if (!tournamentResult.success) {
    const status = tournamentResult.error === TOURNAMENT_NOT_FOUND ? 404 : 500;
    return new Response(tournamentResult.error, { status });
  }

  // add existing player to tournament_players table
  const addPlayerToTournament = await addPlayer(
    data.value.name,
    data.value.tournamentId,
    null,
    null,
    data.value.poolId ?? null,
  );

  // check if player was added to tournament_players table
  if (!addPlayerToTournament.success) {
    return new Response("Error adding player to tournament_players table", {
      status: 400,
    });
  }
  return Response.json(addPlayerToTournament.value);
}
