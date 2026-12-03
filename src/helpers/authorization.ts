import "server-only";
import { getSession } from "@/helpers/getsession";
import { getTournamentWithId } from "@/database/getTournament";
import { Result } from "@/types/result";
import Tournament from "@/types/Tournament";
import type { UserAccountInfo } from "@/context/UserContext";
import { UNAUTHORIZED } from "@/helpers/actionErrors";

// Server-side access checks, used by Server Actions (src/actions) and API
// routes. Not an action module itself: these must never be callable from the
// client.

export async function requireSession(): Promise<
  Result<UserAccountInfo, string>
> {
  const session = await getSession();
  if (!session.success) {
    return { success: false, error: UNAUTHORIZED };
  }
  return session;
}

export async function requireAdmin(): Promise<Result<UserAccountInfo, string>> {
  const session = await requireSession();
  if (!session.success || session.value.role !== "admin") {
    return { success: false, error: UNAUTHORIZED };
  }
  return session;
}

// Logged-in users can view any tournament; anonymous visitors only those with
// public results. Mirrors the check in app/[locale]/tournament/[id]/page.tsx.
export async function requireTournamentAccess(
  tournamentId: number,
): Promise<Result<Tournament, string>> {
  const [tournament, session] = await Promise.all([
    getTournamentWithId(tournamentId),
    getSession(),
  ]);

  if (session.success) {
    return tournament;
  }

  // Don't reveal whether a non-public tournament exists
  if (!tournament.success || !tournament.value.public_results) {
    return { success: false, error: UNAUTHORIZED };
  }

  return tournament;
}
