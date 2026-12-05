"use server";

// Server Actions are public HTTP endpoints: every export here must validate
// its (untrusted) arguments and check access itself before touching the
// database layer.

import { z } from "zod";
import * as tournaments from "@/database/getTournament";
import * as tournamentPlayers from "@/database/getTournamentPlayers";
import * as pools from "@/database/getPools";
import * as rounds from "@/database/getRounds";
import * as addTournament from "@/database/addTournament";
import * as removePlayer from "@/database/removeTournamentPlayer";
import * as withdrawal from "@/database/setPlayerWithdrawn";
import { INVALID_INPUT } from "@/helpers/actionErrors";
import { tournamentIdSchema } from "@/helpers/tournamentId";
import {
  requireAdmin,
  requireSession,
  requireTournamentAccess,
} from "@/helpers/authorization";

const tournamentId = tournamentIdSchema;
const invalid = { success: false as const, error: INVALID_INPUT };

export async function getTournamentWithId(id: number) {
  if (!tournamentId.safeParse(id).success) {
    return invalid;
  }
  return requireTournamentAccess(id);
}

export async function getTournamentPlayers(id: number) {
  if (!tournamentId.safeParse(id).success) {
    return invalid;
  }
  const access = await requireTournamentAccess(id);
  if (!access.success) {
    return access;
  }
  return tournamentPlayers.getTournamentPlayers(id);
}

export async function getPools(id: number) {
  if (!tournamentId.safeParse(id).success) {
    return invalid;
  }
  const access = await requireTournamentAccess(id);
  if (!access.success) {
    return access;
  }
  return pools.getPools(id);
}

export async function getRounds(id: number) {
  if (!tournamentId.safeParse(id).success) {
    return invalid;
  }
  const access = await requireTournamentAccess(id);
  if (!access.success) {
    return access;
  }
  return rounds.getRounds(id);
}

export async function getRecentTournaments(offset: number) {
  if (!z.number().int().nonnegative().safeParse(offset).success) {
    return invalid;
  }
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

const createTournamentArgs = z.tuple([
  z.date(),
  z.array(z.object({ type: z.enum(["pools", "elimination"]) })).min(1),
  z.string().trim().min(1),
  z.boolean().optional(),
  z.boolean().optional(),
]);

export async function createTournament(
  ...args: Parameters<typeof addTournament.createTournament>
) {
  const input = createTournamentArgs.safeParse(args);
  if (!input.success) {
    return invalid;
  }
  const session = await requireAdmin();
  if (!session.success) {
    return session;
  }
  return addTournament.createTournament(...input.data);
}

const removePlayerArgs = z.tuple([tournamentId, z.string().min(1)]);

export async function removeTournamentPlayer(
  id: number,
  playerName: string,
) {
  const input = removePlayerArgs.safeParse([id, playerName]);
  if (!input.success) {
    return invalid;
  }
  const session = await requireAdmin();
  if (!session.success) {
    return session;
  }
  return removePlayer.removeTournamentPlayer(...input.data);
}

const withdrawnArgs = z.tuple([tournamentId, z.string().min(1), z.boolean()]);

/** Marks a fencer as withdrawn from the tournament (or reinstates them). Admin only. */
export async function setTournamentPlayerWithdrawn(
  id: number,
  playerName: string,
  withdrawn: boolean,
) {
  const input = withdrawnArgs.safeParse([id, playerName, withdrawn]);
  if (!input.success) {
    return invalid;
  }
  const session = await requireAdmin();
  if (!session.success) {
    return session;
  }
  return withdrawal.setPlayerWithdrawn(...input.data);
}
