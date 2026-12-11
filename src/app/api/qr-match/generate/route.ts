import { addQRMatch } from "@/database/addQRMatch";
import { generateQRMatchData } from "@/helpers/generateMatchId";
import { getSession } from "@/helpers/getsession";
import { jsonParser } from "@/helpers/jsonParser";
import { isTournamentId } from "@/helpers/tournamentId";
import { db } from "@/database/database";
import { getWithdrawnPlayers } from "@/database/setPlayerWithdrawn";

interface GenerateQRRequest {
  player1: string;
  player2: string;
  tournamentId: number;
  match: number;
  round_id?: number | null;
}

export async function POST(request: Request) {
  const json = await request.text();
  const data = jsonParser<GenerateQRRequest>(json);

  const token = await getSession();
  if (!token.success) {
    return new Response(`Unauthorized access`, {
      status: 403,
    });
  }

  if (token.value.role !== 'admin') {
    return new Response(`Unauthorized access`, {
      status: 403
    });
  }

  if (!data.success) {
    return new Response(`Error reading request`, {
      status: 400,
    });
  }

  const { player1, player2, tournamentId, match, round_id = null } = data.value;

  if (!isTournamentId(tournamentId)) {
    return new Response("Invalid tournament ID", { status: 400 });
  }

  // Fetch tournament settings to check if submitter identity is required
  const tournament = await db
    .selectFrom('tournaments')
    .select(['require_submitter_identity'])
    .where('id', '=', tournamentId)
    .executeTakeFirst();

  if (!tournament) {
    return new Response(`Tournament not found`, {
      status: 404,
    });
  }

  // Withdrawn fencers can't continue
  const withdrawn = await getWithdrawnPlayers(tournamentId, [player1, player2]);
  if (!withdrawn.success) {
    return new Response(withdrawn.error, { status: 500 });
  }
  if (withdrawn.value.length) {
    return new Response(`Withdrawn: ${withdrawn.value.join(", ")}`, {
      status: 409,
    });
  }

  // Generate match ID and QR data
  const PRODUCTION_URL = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  const PREVIEW_URL = process.env.NEXT_PUBLIC_BASE_URL
    ? `https://${process.env.NEXT_PUBLIC_BASE_URL}`
    : `https://${process.env.VERCEL_URL}`;
  const DEVELOPMENT_URL = `http://localhost:3000`;
  const baseUrl =
    process.env.VERCEL_ENV === "production"
      ? PRODUCTION_URL
      : process.env.VERCEL_ENV === "preview"
      ? PREVIEW_URL
      : DEVELOPMENT_URL;
  const qrMatchData = generateQRMatchData(
    player1,
    player2,
    tournamentId,
    baseUrl,
    tournament.require_submitter_identity ?? false
  );

  // Log QR payload in non-production environments for debugging
  if (process.env.VERCEL_ENV !== "production") {
    console.log("[QR Debug] Generated QR match payload:", JSON.stringify(qrMatchData, null, 2));
  }

  // Store the match data for later retrieval
  const storeResult = await addQRMatch({
    match_id: qrMatchData.matchId,
    tournament_id: tournamentId,
    player1,
    player2,
    match,
    round_id,
  });

  if (!storeResult.success) {
    return new Response(`Error storing match data: ${storeResult.error}`, {
      status: 500,
    });
  }

  return new Response(JSON.stringify(qrMatchData));
}
