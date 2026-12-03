import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  getTournamentWithId,
  getTournamentPlayers,
  getPools,
  getRounds,
  getRecentTournaments,
  getTournamentsForSeeding,
  createTournament,
  removeTournamentPlayer,
} from "./tournaments";
import { getPlayer } from "./players";
import { getSession } from "@/helpers/getsession";
import * as tournamentsDb from "@/database/getTournament";
import * as tournamentPlayersDb from "@/database/getTournamentPlayers";
import * as poolsDb from "@/database/getPools";
import * as roundsDb from "@/database/getRounds";
import * as addTournamentDb from "@/database/addTournament";
import * as removePlayerDb from "@/database/removeTournamentPlayer";
import * as playersDb from "@/database/getPlayers";

vi.mock("@/helpers/getsession", () => ({ getSession: vi.fn() }));
vi.mock("@/database/getTournament", () => ({
  getTournamentWithId: vi.fn(),
  getRecentTournaments: vi.fn(),
  getTournamentsForSeeding: vi.fn(),
}));
vi.mock("@/database/getTournamentPlayers", () => ({
  getTournamentPlayers: vi.fn(),
}));
vi.mock("@/database/getPools", () => ({ getPools: vi.fn() }));
vi.mock("@/database/getRounds", () => ({ getRounds: vi.fn() }));
vi.mock("@/database/addTournament", () => ({ createTournament: vi.fn() }));
vi.mock("@/database/removeTournamentPlayer", () => ({
  removeTournamentPlayer: vi.fn(),
}));
vi.mock("@/database/getPlayers", () => ({ getPlayer: vi.fn() }));

const UNAUTHORIZED = { success: false, error: "Unauthorized" };
const ok = <T>(value: T) => ({ success: true as const, value });

const anonymous = () =>
  vi.mocked(getSession).mockResolvedValue({
    success: false,
    error: "No cookie found",
  });
const loggedInAs = (role: "user" | "admin") =>
  vi.mocked(getSession).mockResolvedValue(ok({ name: "someone", role }) as any);

const tournament = (publicResults: boolean) =>
  ok({ id: 1, name: "Cup", public_results: publicResults }) as any;

describe("tournament read actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(tournamentPlayersDb.getTournamentPlayers).mockResolvedValue(
      ok([]) as any,
    );
    vi.mocked(poolsDb.getPools).mockResolvedValue(ok([]) as any);
    vi.mocked(roundsDb.getRounds).mockResolvedValue(ok([]) as any);
  });

  it("lets logged-in users view non-public tournaments", async () => {
    loggedInAs("user");
    vi.mocked(tournamentsDb.getTournamentWithId).mockResolvedValue(
      tournament(false),
    );

    expect(await getTournamentWithId(1)).toEqual(tournament(false));
    expect(await getTournamentPlayers(1)).toEqual(ok([]));
  });

  it("lets anonymous visitors view public tournaments", async () => {
    anonymous();
    vi.mocked(tournamentsDb.getTournamentWithId).mockResolvedValue(
      tournament(true),
    );

    expect(await getTournamentWithId(1)).toEqual(tournament(true));
    expect(await getTournamentPlayers(1)).toEqual(ok([]));
    expect(await getPools(1)).toEqual(ok([]));
    expect(await getRounds(1)).toEqual(ok([]));
  });

  it("hides non-public tournaments from anonymous visitors", async () => {
    anonymous();
    vi.mocked(tournamentsDb.getTournamentWithId).mockResolvedValue(
      tournament(false),
    );

    expect(await getTournamentWithId(1)).toEqual(UNAUTHORIZED);
    expect(await getTournamentPlayers(1)).toEqual(UNAUTHORIZED);
    expect(await getPools(1)).toEqual(UNAUTHORIZED);
    expect(await getRounds(1)).toEqual(UNAUTHORIZED);
    expect(tournamentPlayersDb.getTournamentPlayers).not.toHaveBeenCalled();
    expect(poolsDb.getPools).not.toHaveBeenCalled();
    expect(roundsDb.getRounds).not.toHaveBeenCalled();
  });

  it("doesn't reveal whether a tournament exists to anonymous visitors", async () => {
    anonymous();
    vi.mocked(tournamentsDb.getTournamentWithId).mockResolvedValue({
      success: false,
      error: "No tournaments found",
    });

    expect(await getTournamentWithId(999)).toEqual(UNAUTHORIZED);
  });

  it("requires a session for recent tournaments and players", async () => {
    anonymous();
    expect(await getRecentTournaments(0)).toEqual(UNAUTHORIZED);
    expect(await getPlayer()).toEqual(UNAUTHORIZED);
    expect(tournamentsDb.getRecentTournaments).not.toHaveBeenCalled();
    expect(playersDb.getPlayer).not.toHaveBeenCalled();

    loggedInAs("user");
    vi.mocked(tournamentsDb.getRecentTournaments).mockResolvedValue(
      ok([]) as any,
    );
    vi.mocked(playersDb.getPlayer).mockResolvedValue(ok(["Alice"]));
    expect(await getRecentTournaments(10)).toEqual(ok([]));
    expect(tournamentsDb.getRecentTournaments).toHaveBeenCalledWith(10);
    expect(await getPlayer()).toEqual(ok(["Alice"]));
  });
});

describe("admin-only actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const cases = [
    {
      name: "createTournament",
      call: () => createTournament(new Date(), [{ type: "pools" }], "Cup"),
      db: () => addTournamentDb.createTournament,
    },
    {
      name: "removeTournamentPlayer",
      call: () => removeTournamentPlayer(1, "Alice"),
      db: () => removePlayerDb.removeTournamentPlayer,
    },
    {
      name: "getTournamentsForSeeding",
      call: () => getTournamentsForSeeding(),
      db: () => tournamentsDb.getTournamentsForSeeding,
    },
  ];

  it.each(cases)("$name rejects anonymous callers", async ({ call, db }) => {
    anonymous();
    expect(await call()).toEqual(UNAUTHORIZED);
    expect(db()).not.toHaveBeenCalled();
  });

  it.each(cases)("$name rejects non-admin users", async ({ call, db }) => {
    loggedInAs("user");
    expect(await call()).toEqual(UNAUTHORIZED);
    expect(db()).not.toHaveBeenCalled();
  });

  it.each(cases)("$name runs for admins", async ({ call, db }) => {
    loggedInAs("admin");
    vi.mocked(db()).mockResolvedValue(ok("done") as any);
    expect(await call()).toEqual(ok("done"));
    expect(db()).toHaveBeenCalledOnce();
  });

  it("passes all arguments through to createTournament", async () => {
    loggedInAs("admin");
    vi.mocked(addTournamentDb.createTournament).mockResolvedValue(
      ok({}) as any,
    );
    const date = new Date("2026-12-03");

    await createTournament(date, [{ type: "elimination" }], "Cup", true, true);

    expect(addTournamentDb.createTournament).toHaveBeenCalledWith(
      date,
      [{ type: "elimination" }],
      "Cup",
      true,
      true,
    );
  });
});
