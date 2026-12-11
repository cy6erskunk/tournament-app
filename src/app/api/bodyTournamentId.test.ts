import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST as addPlayerPOST } from "./addplayer/route";
import { POST as newPlayerPOST } from "./newplayer/route";
import { POST as removePlayerPOST } from "./removeplayer/route";
import { POST as qrGeneratePOST } from "./qr-match/generate/route";
import {
  POST as matchPOST,
  PUT as matchPUT,
  DELETE as matchDELETE,
} from "./matches/route";
import { getSession } from "@/helpers/getsession";
import { getTournamentWithId } from "@/database/getTournament";
import { addPlayer, newPlayer } from "@/database/newPlayer";
import { removeTournamentPlayer } from "@/database/removeTournamentPlayer";
import { addMatch } from "@/database/addMatch";
import { updateMatch } from "@/database/updateMatch";
import { deleteMatch } from "@/database/deleteMatch";
import { getWithdrawnPlayers } from "@/database/setPlayerWithdrawn";
import { addQRMatch } from "@/database/addQRMatch";
import { db } from "@/database/database";

// Routes that take the tournament id in the JSON body must reject anything
// that isn't a positive int4 before touching the database

vi.mock("@/helpers/getsession", () => ({ getSession: vi.fn() }));
vi.mock("@/database/getTournament", () => ({ getTournamentWithId: vi.fn() }));
vi.mock("@/database/newPlayer", () => ({ addPlayer: vi.fn(), newPlayer: vi.fn() }));
vi.mock("@/database/removeTournamentPlayer", () => ({
  removeTournamentPlayer: vi.fn(),
}));
vi.mock("@/database/addMatch", () => ({ addMatch: vi.fn() }));
vi.mock("@/database/updateMatch", () => ({ updateMatch: vi.fn() }));
vi.mock("@/database/deleteMatch", () => ({ deleteMatch: vi.fn() }));
vi.mock("@/database/setPlayerWithdrawn", () => ({ getWithdrawnPlayers: vi.fn() }));
vi.mock("@/database/addQRMatch", () => ({ addQRMatch: vi.fn() }));
vi.mock("@/database/database", () => ({ db: { selectFrom: vi.fn() } }));

const INVALID_BODY_IDS = [0, -1, 1.5, 2147483648, "7", "1e3", null, true];

const req = (method: string, body: object) =>
  new Request("http://localhost/api/x", { method, body: JSON.stringify(body) });

const match = { player1: "A", player2: "B", winner: "A", match: 1, round_id: 1 };

const routes: [string, (id: unknown) => Promise<Response>][] = [
  ["addplayer", (id) => addPlayerPOST(req("POST", { name: "A", tournamentId: id }))],
  ["newplayer", (id) => newPlayerPOST(req("POST", { name: "A", tournamentId: id }))],
  [
    "removeplayer",
    (id) => removePlayerPOST(req("POST", { name: "A", tournamentId: id })),
  ],
  [
    "qr-match/generate",
    (id) =>
      qrGeneratePOST(req("POST", { player1: "A", player2: "B", match: 1, tournamentId: id })),
  ],
  ["matches POST", (id) => matchPOST(req("POST", { ...match, tournament_id: id }))],
  ["matches PUT", (id) => matchPUT(req("PUT", { ...match, tournament_id: id }))],
  ["matches DELETE", (id) => matchDELETE(req("DELETE", { ...match, tournament_id: id }))],
];

const dbCalls = () => [
  getTournamentWithId,
  addPlayer,
  newPlayer,
  removeTournamentPlayer,
  addMatch,
  updateMatch,
  deleteMatch,
  getWithdrawnPlayers,
  addQRMatch,
  db.selectFrom,
];

describe("tournament id in the request body", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue({
      success: true,
      value: { name: "admin", role: "admin" },
    });
  });

  describe.each(routes)("%s", (_name, call) => {
    it.each(INVALID_BODY_IDS)("returns 400 for tournament id %j", async (id) => {
      const response = await call(id);

      expect(response.status).toBe(400);
      expect(await response.text()).toBe("Invalid tournament ID");
      for (const fn of dbCalls()) {
        expect(fn).not.toHaveBeenCalled();
      }
    });

    it("returns 400 when the tournament id is missing", async () => {
      const response = await call(undefined);

      expect(response.status).toBe(400);
      expect(await response.text()).toBe("Invalid tournament ID");
    });
  });
});
