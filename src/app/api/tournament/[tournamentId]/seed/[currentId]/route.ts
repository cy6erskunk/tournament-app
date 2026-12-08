import { getTournamentPlayers } from "@/database/getTournamentPlayers";
import { addPlayers } from "@/database/newPlayer";
import { getRounds } from "@/database/getRounds";
import { getSession } from "@/helpers/getsession";
import { assignSeeds, rankForSeeding } from "@/helpers/bracketSeeding";
import { ALREADY_SEEDED } from "@/helpers/actionErrors";
import { Player } from "@/types/Player";

type Params = {
  params: Promise<{
    tournamentId: string;
    currentId: string;
  }>;
};

export async function GET(request: Request, { params }: Params) {
  const { tournamentId, currentId } = await params;

  const token = await getSession();
  if (!token.success) {
    return new Response(`Unauthorized access`, {
      status: 403,
    });
  }

  if (token.value.role !== "admin") {
    return new Response(`Unauthorized access`, {
      status: 403,
    });
  }

  if (
    !tournamentId ||
    Array.isArray(tournamentId) ||
    tournamentId == "" ||
    !currentId ||
    Array.isArray(currentId) ||
    currentId == ""
  ) {
    return new Response(`Error fetching tournament players`, {
      status: 400,
    });
  }

  const tid = Number(tournamentId);
  const target = Number(currentId);

  if (!Number.isSafeInteger(tid) || !Number.isSafeInteger(target)) {
    return new Response(`Error fetching tournament players`, {
      status: 400,
    });
  }

  // An elimination round that follows a pools round is seeded from that pools
  // round (seed-from-pools), never from another tournament
  const targetRounds = await getRounds(target);
  if (!targetRounds.success) {
    return new Response("Could not fetch rounds", { status: 400 });
  }
  const poolsBeforeElimination = targetRounds.value.some(
    (pools) =>
      pools.type === "pools" &&
      targetRounds.value.some(
        (elim) => elim.type === "elimination" && elim.round_order > pools.round_order,
      ),
  );
  if (poolsBeforeElimination) {
    return new Response("Elimination follows a pools round; seed it from that round", {
      status: 400,
    });
  }

  // Seeding again would add a second draw to a bracket that may already be
  // under way
  const targetPlayers = await getTournamentPlayers(target);
  if (!targetPlayers.success) {
    return new Response(targetPlayers.error, { status: 500 });
  }
  if (targetPlayers.value.some((p) => p.player.bracket_seed !== null)) {
    return new Response(ALREADY_SEEDED, { status: 409 });
  }

  const status = await getTournamentPlayers(tid);

  if (!status.success) {
    return new Response(status.error, {
      status: 400,
    });
  }

  // Same order as seeding from a pools round: win %, then hit index, then
  // hits scored, remaining ties at random
  const res = assignSeeds(rankForSeeding(status.value));
  for (const player of res) {
    if (!player) continue;
    // Move the fencer into the target tournament, without the source's bouts
    player.player.tournament_id = target;
    player.matches = [];
  }

  // Byes stay in the response as nulls: the bracket reads them as empty slots
  const added = await addPlayers(res.filter((p): p is Player => p !== null));

  if (!added.success) {
    return new Response(added.error, {
      status: 400,
    });
  }

  return new Response(JSON.stringify(res), {
    status: 200,
  });
}
