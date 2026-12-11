import { addMatch } from "@/database/addMatch";
import { deleteMatch } from "@/database/deleteMatch";
import { updateMatch } from "@/database/updateMatch";
import { getWithdrawnPlayers } from "@/database/setPlayerWithdrawn";
import { getSession } from "@/helpers/getsession";
import { jsonParser } from "@/helpers/jsonParser";
import { isTournamentId } from "@/helpers/tournamentId";
import { NewMatch } from "@/types/MatchTypes";

export async function POST(request: Request) {
  const json = await request.text();
  const data = jsonParser<NewMatch>(json);

  const token = await getSession();
  if (!token.success) {
    return new Response(`Unauthorized access`, {
      status: 403,
    });
  }

  if (token.value.role !== 'admin') {
    return new Response(`Unauthorized access`, {
      status: 403,
    });
  }

  if (!data.success) {
    return new Response(`Error reading match`, {
      status: 400,
    });
  }

  if (!isTournamentId(data.value.tournament_id)) {
    return new Response("Invalid tournament ID", { status: 400 });
  }

  if (data.value.winner === null) {
    return new Response(`Winner cannot be null`, {
      status: 400,
    });
  }

  // Withdrawn fencers can't continue
  const withdrawn = await getWithdrawnPlayers(data.value.tournament_id, [
    data.value.player1,
    data.value.player2,
  ]);
  if (!withdrawn.success) {
    return new Response(withdrawn.error, { status: 500 });
  }
  if (withdrawn.value.length) {
    return new Response(`Withdrawn: ${withdrawn.value.join(", ")}`, {
      status: 409,
    });
  }

  // add match to matches table
  const matchResult = await addMatch(data.value);

  if (!matchResult.success) {
    let status = 400;

    // Unique key violation (Duplicate entry)
    if (matchResult.error.code === 23505) {
      status = 409;
    }

    return new Response(matchResult.error.value, {
      status: status,
    });
  }

  return new Response(JSON.stringify(matchResult.value));
}

export function GET(request: Request) {
  // Get the id from the request query

  return new Response(`Hello world`, { status: 200 });
}

export async function PUT(request: Request) {
  // Get the id from the request query
  const json = await request.text();
  const data = jsonParser<NewMatch>(json);

  const token = await getSession();
  if (!token.success) {
    return new Response(`Unauthorized access`, {
      status: 403,
    });
  }

  if (token.value.role !== 'admin') {
    return new Response(`Unauthorized access`, {
      status: 403,
    });
  }

  if (!data.success) {
    return new Response(`Error reading match`, {
      status: 400,
    });
  }

  if (!isTournamentId(data.value.tournament_id)) {
    return new Response("Invalid tournament ID", { status: 400 });
  }

  if (data.value.winner === null) {
    return new Response(`Winner cannot be null`, {
      status: 400,
    });
  }

  // add match to matches table
  const matchResult = await updateMatch(data.value);
  if (!matchResult.success) {
    return new Response(matchResult.error.value, {
      status: 400,
    });
  }

  return new Response(JSON.stringify(matchResult.value));
}

export async function DELETE(request: Request) {
  // Get the id from the request query
  const json = await request.text();
  const data = jsonParser<NewMatch>(json);

  const token = await getSession();
  if (!token.success) {
    return new Response(`Unauthorized access`, {
      status: 403,
    });
  }

  if (token.value.role !== 'admin') {
    return new Response(`Unauthorized access`, {
      status: 403,
    });
  }

  if (!data.success) {
    return new Response(`Error reading match`, {
      status: 400,
    });
  }

  if (!isTournamentId(data.value.tournament_id)) {
    return new Response("Invalid tournament ID", { status: 400 });
  }

  const matchResult = await deleteMatch(data.value);

  if (!matchResult.success) {
    return new Response(`Error deleting match: ${matchResult.error}`, {
      status: 400,
    });
  }

  return new Response(JSON.stringify(matchResult.value));
}
