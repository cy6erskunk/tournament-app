import { updateMatch } from "@/database/updateMatch";
import { addMatch } from "@/database/addMatch";
import { getQRMatch, removeQRMatch } from "@/database/addQRMatch";
import { QRMatchResult } from "@/types/QRMatch";
import { jsonParser } from "@/helpers/jsonParser";
import { db } from "@/database/database";
import { getWithdrawnPlayers } from "@/database/setPlayerWithdrawn";
import { validateSubmitter } from "@/helpers/validateSubmitter";
import { QRMatchSubmissionSchema } from "@/validation/qrMatchValidation";

function getCorsHeaders() {
  const isDev = process.env.NODE_ENV === 'development';
  const allowedOrigin = isDev ? '*' : process.env.CORS_ALLOWED_ORIGIN || '';

  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  };
}

export function OPTIONS(request: Request) {
  return new Response(null, {
    status: 200,
    headers: getCorsHeaders(),
  });
}

export async function POST(request: Request) {
  const json = await request.text();
  const data = jsonParser<QRMatchResult>(json);

  if (!data.success) {
    return new Response(`Error reading match result`, {
      status: 400,
      headers: getCorsHeaders(),
    });
  }

  const { matchId, deviceToken, player1_hits, player2_hits, winner } = data.value;

  // Retrieve match data from storage using matchId
  const matchDataResult = await getQRMatch(matchId);
  if (!matchDataResult.success) {
    console.error('QR match retrieval failed:', matchDataResult.error);
    return new Response(`Invalid or expired match ID`, {
      status: 404,
      headers: getCorsHeaders(),
    });
  }

  const matchData = matchDataResult.value;

  // Validate complete submission (including winner against actual players) using Zod
  const submissionData: Record<string, unknown> = {
    matchId,
    player1_hits,
    player2_hits,
    winner,
    player1: matchData.player1,
    player2: matchData.player2,
  };

  // Only add deviceToken if it's defined
  if (deviceToken !== undefined) {
    submissionData.deviceToken = deviceToken;
  }

  const validation = QRMatchSubmissionSchema.safeParse(submissionData);

  if (!validation.success) {
    const errors = validation.error.issues.map(err => err.message).join(', ');
    return new Response(errors, {
      status: 400,
      headers: getCorsHeaders(),
    });
  }

  // Check if tournament requires submitter identity
  const tournament = await db
    .selectFrom('tournaments')
    .select(['require_submitter_identity'])
    .where('id', '=', matchData.tournament_id)
    .executeTakeFirst();

  if (!tournament) {
    return new Response(`Tournament not found`, {
      status: 404,
      headers: getCorsHeaders(),
    });
  }

  // Verify device token if tournament requires submitter identity
  const submitterValidation = await validateSubmitter(deviceToken, !!tournament.require_submitter_identity);

  if (!submitterValidation.success) {
    return new Response(submitterValidation.error, {
      status: submitterValidation.status,
      headers: getCorsHeaders(),
    });
  }

  const submitterToken = submitterValidation.submitterToken;

  // A fencer may have withdrawn after the QR code was generated
  const withdrawn = await getWithdrawnPlayers(matchData.tournament_id, [
    matchData.player1,
    matchData.player2,
  ]);
  if (!withdrawn.success) {
    return new Response(withdrawn.error, {
      status: 500,
      headers: getCorsHeaders(),
    });
  }
  if (withdrawn.value.length) {
    return new Response(`Withdrawn: ${withdrawn.value.join(", ")}`, {
      status: 409,
      headers: getCorsHeaders(),
    });
  }

  // Check if this is a new match or an update to existing match
  // Prepare audit trail data upfront to avoid race conditions
  const submittedAt = new Date();
  const matchData_with_audit = {
    player1: matchData.player1,
    player2: matchData.player2,
    tournament_id: matchData.tournament_id,
    match: matchData.match,
    round_id: matchData.round_id ?? null,
    player1_hits,
    player2_hits,
    winner,
    submitted_by_token: submitterToken || null,
    submitted_at: submittedAt,
  };

  // First try to update an existing match
  const updateResult = await updateMatch(matchData_with_audit);

  let matchResult;
  if (!updateResult.success) {
    // If update fails, try to add as new match
    const addResult = await addMatch(matchData_with_audit);

    if (!addResult.success) {
      // Unique key violation: the bout was already recorded
      const status = addResult.error.code === 23505 ? 409 : 400;

      return new Response(addResult.error.value, {
        status,
        headers: getCorsHeaders(),
      });
    }

    matchResult = addResult;
  } else {
    matchResult = updateResult;
  }

  // Clean up stored match data
  await removeQRMatch(matchId);

  // Remove sensitive device token from response
  const { submitted_by_token, ...matchResponse } = matchResult.value;

  return new Response(JSON.stringify({
    success: true,
    match: matchResponse
  }), {
    headers: {
      'Content-Type': 'application/json',
      ...getCorsHeaders(),
    },
  });
}