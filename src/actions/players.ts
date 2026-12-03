"use server";

// Server Actions are public HTTP endpoints: every export here must check
// access itself before touching the database layer.

import * as players from "@/database/getPlayers";
import { requireSession } from "@/helpers/authorization";

export async function getPlayer() {
  const session = await requireSession();
  if (!session.success) {
    return session;
  }
  return players.getPlayer();
}
