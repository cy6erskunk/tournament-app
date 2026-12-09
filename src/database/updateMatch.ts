import "server-only";
import { Result } from "@/types/result";
import { db } from "./database";
import { NewMatch, MatchRow } from "@/types/MatchTypes";

export async function updateMatch(
  form: NewMatch,
): Promise<Result<MatchRow, { value: string }>> {
  try {
    const match = await db
      .selectFrom("matches")
      .select(["player1", "player2"])
      .where((eb) =>
        eb.or([
          eb("player1", "=", form.player1),
          eb("player1", "=", form.player2),
        ]),
      )
      .where((eb) =>
        eb.or([
          eb("player2", "=", form.player2),
          eb("player2", "=", form.player1),
        ]),
      )
      .where("tournament_id", "=", form.tournament_id)
      .where((eb) =>
        form.round_id != null
          ? eb("round_id", "=", form.round_id)
          : eb("round_id", "is", null),
      )
      .executeTakeFirst();

    let p1 = form.player1;
    let p1hits = form.player1_hits;
    let p2 = form.player2;
    let p2hits = form.player2_hits;

    if (match?.player1 !== form.player1) {
      p1 = form.player2;
      p1hits = form.player2_hits;
      p2 = form.player1;
      p2hits = form.player1_hits;
    }

    const res = await db
      .updateTable("matches")
      .set({
        player1_hits: p1hits,
        player2_hits: p2hits,
        winner: form.winner,
        submitted_by_token: form.submitted_by_token,
        submitted_at: form.submitted_at,
      })
      .where("player1", "=", p1)
      .where("player2", "=", p2)
      .where("tournament_id", "=", form.tournament_id)
      .where((eb) =>
        form.round_id != null
          ? eb("round_id", "=", form.round_id)
          : eb("round_id", "is", null),
      )
      .returningAll()
      .executeTakeFirst();
    if (!res) {
      return { success: false, error: { value: "The match was not found" } };
    }

    return { success: true, value: res };
  } catch (error) {
    console.log(error);
    // No unique violation is possible here: the UPDATE never sets the
    // columns of the matches unique index (players, round_id, tournament_id)
    return { success: false, error: { value: "The match could not be saved" } };
  }
}
