import { getTournamentPlayers } from "@/database/getTournamentPlayers";
import { updatePlayersBracketSeeding } from "@/database/newPlayer";
import { getRounds } from "@/database/getRounds";
import { getSession } from "@/helpers/getsession";
import { LeaderboardBuilder } from "@/helpers/leaderboardSort";
import { Player } from "@/types/Player";

type Params = {
  params: Promise<{
    tournamentId: string;
    poolsRoundId: string;
  }>;
};

function seeding(players: Player[]) {
  const participantsCount = players.length;
  const rounds = Math.ceil(Math.log(participantsCount) / Math.log(2));

  if (participantsCount < 2) {
    return [];
  }

  let matches = [[1, 2]];

  for (let round = 1; round < rounds; round++) {
    const roundMatches: number[][] = [];
    const sum = Math.pow(2, round + 1) + 1;

    for (let i = 0; i < matches.length; i++) {
      roundMatches.push([
        changeIntoBye(matches[i][0], participantsCount),
        changeIntoBye(sum - matches[i][0], participantsCount),
      ]);
      roundMatches.push([
        changeIntoBye(sum - matches[i][1], participantsCount),
        changeIntoBye(matches[i][1], participantsCount),
      ]);
    }
    matches = roundMatches;
  }

  return matches;
}

function changeIntoBye(seed: number, playerCount: number) {
  return seed <= playerCount ? seed : -1;
}

export async function POST(request: Request, { params }: Params) {
  const { tournamentId, poolsRoundId } = await params;

  const token = await getSession();
  if (!token.success || token.value.role !== "admin") {
    return new Response("Unauthorized access", { status: 403 });
  }

  const tid = Number(tournamentId);
  const rid = Number(poolsRoundId);

  if (!Number.isSafeInteger(tid) || !Number.isSafeInteger(rid)) {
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

  // Rank players exactly as the leaderboard does for the pools round: only
  // pools-round matches count, players with fewer than 2 bouts rank last, then
  // win percentage, then hit index. Players with no pools-round bouts are still
  // seeded (at the bottom), mirroring how the leaderboard lists them.
  const playersWithPoolMatches: Player[] = new LeaderboardBuilder()
    .players(status.value)
    .round(rid)
    .ascending()
    .column("percentage")
    .sort();

  const seedPairs = seeding(playersWithPoolMatches);
  if (seedPairs.length === 0) {
    return new Response("Not enough players to seed", { status: 400 });
  }

  // Assign bracket_match and bracket_seed to each player in-memory
  const seededPlayers: Player[] = seedPairs
    .flatMap((seeds, i) => {
      const p1 = playersWithPoolMatches[seeds[0] - 1] ?? null;
      const p2 = playersWithPoolMatches[seeds[1] - 1] ?? null;

      if (p1) {
        p1.player.bracket_match = i + 1;
        p1.player.bracket_seed = seeds[0];
      }
      if (p2) {
        p2.player.bracket_match = i + 1;
        p2.player.bracket_seed = seeds[1];
      }

      return [p1, p2];
    })
    .filter((p): p is Player => p !== null);

  const updated = await updatePlayersBracketSeeding(seededPlayers);
  if (!updated.success) {
    return new Response(updated.error, { status: 400 });
  }

  // Apply updated bracket data to the full player list and return
  const bracketMap = new Map(
    seededPlayers.map((p) => [
      p.player.player_name,
      { bracket_match: p.player.bracket_match, bracket_seed: p.player.bracket_seed },
    ]),
  );

  const result = status.value.map((p) => {
    const bracket = bracketMap.get(p.player.player_name);
    if (bracket) {
      return { ...p, player: { ...p.player, ...bracket } };
    }
    return p;
  });

  return new Response(JSON.stringify(result), { status: 200 });
}
