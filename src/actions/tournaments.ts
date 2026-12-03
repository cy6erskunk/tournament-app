"use server";

// Server Actions are public HTTP endpoints: every export here must check
// access itself before touching the database layer.

import * as tournaments from "@/database/getTournament";
import * as tournamentPlayers from "@/database/getTournamentPlayers";
import * as pools from "@/database/getPools";
import * as rounds from "@/database/getRounds";
import * as addTournament from "@/database/addTournament";
import * as removePlayer from "@/database/removeTournamentPlayer";
import {
  requireAdmin,
  requireSession,
  requireTournamentAccess,
} from "@/helpers/authorization";

export async function getTournamentWithId(id: number) {
  return requireTournamentAccess(id);
}

export async function getTournamentPlayers(tournamentId: number) {
  const access = await requireTournamentAccess(tournamentId);
  if (!access.success) {
    return access;
  }
  return tournamentPlayers.getTournamentPlayers(tournamentId);
}

export async function getPools(tournamentId: number) {
  const access = await requireTournamentAccess(tournamentId);
  if (!access.success) {
    return access;
  }
  return pools.getPools(tournamentId);
}

export async function getRounds(tournamentId: number) {
  const access = await requireTournamentAccess(tournamentId);
  if (!access.success) {
    return access;
  }
  return rounds.getRounds(tournamentId);
}

export async function getRecentTournaments(offset: number) {
  const session = await requireSession();
  if (!session.success) {
    return session;
  }
  return tournaments.getRecentTournaments(offset);
}

export async function getTournamentsForSeeding() {
  const session = await requireAdmin();
  if (!session.success) {
    return session;
  }
  return tournaments.getTournamentsForSeeding();
}

export async function createTournament(
  ...args: Parameters<typeof addTournament.createTournament>
) {
  const session = await requireAdmin();
  if (!session.success) {
    return session;
  }
  return addTournament.createTournament(...args);
}

export async function removeTournamentPlayer(
  tournamentId: number,
  playerName: string,
) {
  const session = await requireAdmin();
  if (!session.success) {
    return session;
  }
  return removePlayer.removeTournamentPlayer(tournamentId, playerName);
}
