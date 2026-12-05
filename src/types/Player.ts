import type { Selectable } from "kysely";
import { TournamentPlayers } from "@/types/Kysely";
import { MatchRow } from "@/types/MatchTypes";

export type Player = {
  player: Selectable<TournamentPlayers>;
  matches: MatchRow[];
};
