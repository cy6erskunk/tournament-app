import { getPools, createPool, deletePool } from "@/database/getPools";
import { getSession } from "@/helpers/getsession";
import { jsonParser } from "@/helpers/jsonParser";
import { requireTournamentAccess } from "@/helpers/authorization";
import { TOURNAMENT_NOT_FOUND, UNAUTHORIZED } from "@/helpers/actionErrors";
import { parseTournamentIdParam } from "@/helpers/tournamentId";

type CreatePoolData = {
  name?: string;
};

type DeletePoolData = {
  poolId: number;
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ tournamentId: string }> },
) {
  const { tournamentId } = await params;
  const id = parseTournamentIdParam(tournamentId);

  if (id === null) {
    return new Response("Invalid tournament ID", { status: 400 });
  }

  // Same rule as the tournament page: public tournaments are open to anyone
  const access = await requireTournamentAccess(id);
  if (!access.success) {
    if (access.error === UNAUTHORIZED) {
      return new Response("Unauthorized access", { status: 403 });
    }
    if (access.error === TOURNAMENT_NOT_FOUND) {
      return new Response("Tournament not found", { status: 404 });
    }
    return new Response(access.error, { status: 500 });
  }

  const result = await getPools(id);

  if (!result.success) {
    return new Response(result.error, { status: 500 });
  }

  return Response.json(result.value);
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ tournamentId: string }> },
) {
  const session = await getSession();

  if (!session.success) {
    return new Response("Unauthorized", { status: 401 });
  }

  if (session.value.role !== "admin") {
    return new Response("Forbidden", { status: 403 });
  }

  const { tournamentId } = await params;
  const id = parseTournamentIdParam(tournamentId);

  if (id === null) {
    return new Response("Invalid tournament ID", { status: 400 });
  }

  const json = await request.text();
  const data = jsonParser<CreatePoolData>(json);
  const providedName = data.success ? (data.value.name ?? "").trim() : "";

  let name = providedName;
  if (!name) {
    const existingPools = await getPools(id);
    const count = existingPools.success ? existingPools.value.length : 0;
    name = `Pool ${count + 1}`;
  }

  const result = await createPool(id, name);

  if (!result.success) {
    return new Response(result.error, { status: 500 });
  }

  return Response.json(result.value);
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ tournamentId: string }> },
) {
  const session = await getSession();

  if (!session.success) {
    return new Response("Unauthorized", { status: 401 });
  }

  if (session.value.role !== "admin") {
    return new Response("Forbidden", { status: 403 });
  }

  const { tournamentId } = await params;
  const tournId = parseTournamentIdParam(tournamentId);

  if (tournId === null) {
    return new Response("Invalid tournament ID", { status: 400 });
  }

  const json = await request.text();
  const data = jsonParser<DeletePoolData>(json);

  if (!data.success || !data.value.poolId) {
    return new Response("Pool ID is required", { status: 400 });
  }

  const poolId = data.value.poolId;

  const poolsResult = await getPools(tournId);

  if (!poolsResult.success) {
    return new Response(poolsResult.error, { status: 500 });
  }

  const poolBelongsToTournament = poolsResult.value.some(
    (pool) => pool.id === poolId,
  );

  if (!poolBelongsToTournament) {
    return new Response("Pool not found", { status: 404 });
  }

  const result = await deletePool(poolId, tournId);

  if (!result.success) {
    return new Response(result.error, { status: 500 });
  }

  return new Response("OK", { status: 200 });
}
