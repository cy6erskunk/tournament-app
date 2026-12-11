import { getTournamentPlayers } from "@/database/getTournamentPlayers";
import { updatePlayersBracketSeeding } from "@/database/newPlayer";
import { getRounds } from "@/database/getRounds";
import { getSession } from "@/helpers/getsession";
import { rankForPoolSeeding, unfencedPoolBouts } from "@/helpers/poolSeeding";
import { assignSeeds } from "@/helpers/bracketSeeding";
import { ALREADY_SEEDED, POOL_BOUTS_UNFENCED } from "@/helpers/actionErrors";
import { Player } from "@/types/Player";
import { parseIdParam, parseTournamentIdParam } from "@/helpers/tournamentId";

type Params = {
  params: Promise<{
    tournamentId: string;
    poolsRoundId: string;
  }>;
};

export async function POST(request: Request, { params }: Params) {
  const { tournamentId, poolsRoundId } = await params;

  const token = await getSession();
  if (!token.success || token.value.role !== "admin") {
    return new Response("Unauthorized access", { status: 403 });
  }

  const tid = parseTournamentIdParam(tournamentId);
  const rid = parseIdParam(poolsRoundId);

  if (tid === null || rid === null) {
    return new Response("Invalid parameters", { status: 400 });
  }

  // Verify the round belongs to this tournament and is actually a pools round
  const roundsResult = await getRounds(tid);
  if (!roundsResult.success) {
    return new Response("Could not fetch rounds", { status: 400 });
  }
  const targetRound = roundsResult.value.find((r) => r.id === rid);
  if (!targetRound || targetRound.type !== "pools") {
    return new Response("Round not found or not a pools round", { status: 400 });
  }
  // Only the last pools round before an elimination round may seed it: the
  // round right after this one must be an elimination round
  const nextRound = roundsResult.value
    .filter((r) => r.round_order > targetRound.round_order)
    .sort((a, b) => a.round_order - b.round_order)[0];
  if (nextRound?.type !== "elimination") {
    return new Response("Not the last pools round before an elimination round", {
      status: 400,
    });
  }

  const status = await getTournamentPlayers(tid);
  if (!status.success) {
    return new Response(status.error, { status: 400 });
  }

  // Seeding again would reshuffle a bracket that may already be under way
  if (status.value.some((p) => p.player.bracket_seed !== null)) {
    return new Response(ALREADY_SEEDED, { status: 409 });
  }

  // Every fencer still in the competition must have fenced everyone in their
  // pool first; a fencer who can't is marked withdrawn, and so eliminated
  const unfenced = unfencedPoolBouts(status.value, rid);
  if (unfenced.length) {
    return Response.json({ error: POOL_BOUTS_UNFENCED, unfenced }, { status: 409 });
  }

  // Win %, then hit index, then hits scored; remaining ties are drawn at
  // random. Withdrawn fencers are eliminated, and so is anyone left with no
  // bouts in the pools round (only possible alone in a pool).
  const ranked = rankForPoolSeeding(status.value, rid);
  if (ranked.length < 2) {
    return new Response("Not enough players to seed", { status: 400 });
  }
  const seededPlayers = assignSeeds(ranked).filter((p): p is Player => p !== null);

  const updated = await updatePlayersBracketSeeding(tid, seededPlayers);
  if (!updated.success) {
    return new Response(updated.error, {
      status: updated.error === ALREADY_SEEDED ? 409 : 400,
    });
  }

  // Apply the new bracket data to the full player list and return it; the
  // fencers who weren't seeded have had their bracket fields cleared
  const bracketMap = new Map(
    seededPlayers.map((p) => [
      p.player.player_name,
      { bracket_match: p.player.bracket_match, bracket_seed: p.player.bracket_seed },
    ]),
  );

  const result = status.value.map((p) => {
    const bracket = bracketMap.get(p.player.player_name);
    return {
      ...p,
      player: { ...p.player, ...(bracket ?? { bracket_match: null, bracket_seed: null }) },
    };
  });

  return new Response(JSON.stringify(result), { status: 200 });
}
