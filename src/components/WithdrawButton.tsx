"use client";

import { setTournamentPlayerWithdrawn } from "@/actions/tournaments";
import { useTournamentContext } from "@/context/TournamentContext";
import { useUserContext } from "@/context/UserContext";
import type { Player } from "@/types/Player";
import { useTranslations } from "next-intl";
import { useState } from "react";

/** Admin-only toggle: mark a fencer as withdrawn from the tournament, or reinstate them. */
export function WithdrawButton({ player }: { player: Player }) {
  const t = useTranslations("Leaderboard");
  const context = useTournamentContext();
  const account = useUserContext();
  const [busy, setBusy] = useState(false);

  if (account.user?.role !== "admin") return null;

  const name = player.player.player_name;
  const withdrawn = player.player.withdrawn;
  const label = withdrawn ? t("reinstate") : t("markWithdrawn");

  async function toggle() {
    if (busy) return;
    if (!withdrawn && !window.confirm(`${t("markWithdrawn")}: ${name}?`)) return;
    setBusy(true);
    let result: Awaited<ReturnType<typeof setTournamentPlayerWithdrawn>>;
    try {
      result = await setTournamentPlayerWithdrawn(
        player.player.tournament_id,
        name,
        !withdrawn,
      );
    } catch (error) {
      // Network failure, or a stale action id after a deploy
      console.error("Error updating withdrawal:", error);
      window.alert(t("withdrawFailed", { name }));
      return;
    } finally {
      setBusy(false);
    }
    if (!result.success) return;

    context.setPlayers((prev) =>
      prev.map((p) =>
        p && p.player.player_name === name
          ? { ...p, player: { ...p.player, withdrawn: result.value } }
          : p,
      ),
    );
  }

  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={busy}
      aria-label={`${label}: ${name}`}
      className="text-xs px-2 py-1 rounded border border-slate-400 hover:bg-slate-100 text-slate-700 disabled:opacity-50"
    >
      {label}
    </button>
  );
}
