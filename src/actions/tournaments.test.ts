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
  setTournamentPlayerWithdrawn,
} from "./tournaments";
import { getPlayer } from "./players";
import { getSession } from "@/helpers/getsession";
import * as tournamentsDb from "@/database/getTournament";
import * as tournamentPlayersDb from "@/database/getTournamentPlayers";
import * as poolsDb from "@/database/getPools";
import * as roundsDb from "@/database/getRounds";
import * as addTournamentDb from "@/database/addTournament";
import * as removePlayerDb from "@/database/removeTournamentPlayer";
import * as withdrawalDb from "@/database/setPlayerWithdrawn";
import * as playersDb from "@/database/getPlayers";
import { TOURNAMENT_NOT_FOUND } from "@/helpers/actionErrors";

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
vi.mock("@/database/setPlayerWithdrawn", () => ({
  setPlayerWithdrawn: vi.fn(),
  getWithdrawnPlayers: vi.fn(),
}));

const UNAUTHORIZED = { success: false, error: "Unauthorized" };
const INVALID = { success: false, error: "Invalid input" };
const ok = <T>(value: T) => ({ success: true as const, value });

// Deliberately not 1, so a hard-coded id in an action can't pass
const ID = 7;

const anonymous = () =>
  vi.mocked(getSession).mockResolvedValue({
    success: false,
    error: "No cookie found",
  });
const loggedInAs = (role: "user" | "admin") =>
  vi.mocked(getSession).mockResolvedValue(ok({ name: "someone", role }));

const tournament = (publicResults: boolean) =>
  ok({ id: ID, name: "Cup", public_results: publicResults }) as any;

// Malformed values a client could send to a Server Action
const badIds: unknown[] = [
  "7", 7.5, 0, -1, NaN, 2 ** 31, null, undefined, [7], { id: 7 },
];

describe("tournament read actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(tournamentPlayersDb.getTournamentPlayers).mockResolvedValue(
      ok([]),
    );
    vi.mocked(poolsDb.getPools).mockResolvedValue(ok([]));
    vi.mocked(roundsDb.getRounds).mockResolvedValue(ok([]));
  });

  it("lets logged-in users view non-public tournaments", async () => {
    loggedInAs("user");
    vi.mocked(tournamentsDb.getTournamentWithId).mockResolvedValue(
      tournament(false),
    );

    expect(await getTournamentWithId(ID)).toEqual(tournament(false));
    expect(await getTournamentPlayers(ID)).toEqual(ok([]));
    expect(tournamentsDb.getTournamentWithId).toHaveBeenCalledWith(ID);
    expect(tournamentPlayersDb.getTournamentPlayers).toHaveBeenCalledWith(ID);
  });

  it("lets anonymous visitors view public tournaments", async () => {
    anonymous();
    vi.mocked(tournamentsDb.getTournamentWithId).mockResolvedValue(
      tournament(true),
    );

    expect(await getTournamentWithId(ID)).toEqual(tournament(true));
    expect(await getTournamentPlayers(ID)).toEqual(ok([]));
    expect(await getPools(ID)).toEqual(ok([]));
    expect(await getRounds(ID)).toEqual(ok([]));
    expect(tournamentPlayersDb.getTournamentPlayers).toHaveBeenCalledWith(ID);
    expect(poolsDb.getPools).toHaveBeenCalledWith(ID);
    expect(roundsDb.getRounds).toHaveBeenCalledWith(ID);
  });

  it("hides non-public tournaments from anonymous visitors", async () => {
    anonymous();
    vi.mocked(tournamentsDb.getTournamentWithId).mockResolvedValue(
      tournament(false),
    );

    expect(await getTournamentWithId(ID)).toEqual(UNAUTHORIZED);
    expect(await getTournamentPlayers(ID)).toEqual(UNAUTHORIZED);
    expect(await getPools(ID)).toEqual(UNAUTHORIZED);
    expect(await getRounds(ID)).toEqual(UNAUTHORIZED);
    expect(tournamentPlayersDb.getTournamentPlayers).not.toHaveBeenCalled();
    expect(poolsDb.getPools).not.toHaveBeenCalled();
    expect(roundsDb.getRounds).not.toHaveBeenCalled();
  });

  it("doesn't reveal whether a tournament exists to anonymous visitors", async () => {
    anonymous();
    vi.mocked(tournamentsDb.getTournamentWithId).mockResolvedValue({
      success: false,
      error: TOURNAMENT_NOT_FOUND,
    });
    expect(await getTournamentWithId(999)).toEqual(UNAUTHORIZED);

    vi.mocked(tournamentsDb.getTournamentWithId).mockResolvedValue({
      success: false,
      error: "Error fetching tournaments",
    });
    expect(await getTournamentPlayers(ID)).toEqual(UNAUTHORIZED);
    expect(tournamentPlayersDb.getTournamentPlayers).not.toHaveBeenCalled();
  });

  it("returns the lookup error to logged-in users when a tournament is missing", async () => {
    loggedInAs("user");
    const missing = { success: false as const, error: TOURNAMENT_NOT_FOUND };
    vi.mocked(tournamentsDb.getTournamentWithId).mockResolvedValue(missing);

    expect(await getTournamentWithId(ID)).toEqual(missing);
    expect(await getTournamentPlayers(ID)).toEqual(missing);
    expect(tournamentPlayersDb.getTournamentPlayers).not.toHaveBeenCalled();
  });

  it.each([
    ["getTournamentWithId", getTournamentWithId],
    ["getTournamentPlayers", getTournamentPlayers],
    ["getPools", getPools],
    ["getRounds", getRounds],
  ])("%s rejects malformed ids before any lookup", async (_, action) => {
    loggedInAs("admin");
    for (const id of badIds) {
      expect(await action(id as number)).toEqual(INVALID);
    }
    expect(getSession).not.toHaveBeenCalled();
    expect(tournamentsDb.getTournamentWithId).not.toHaveBeenCalled();
  });

  it("requires a session for recent tournaments and players", async () => {
    anonymous();
    expect(await getRecentTournaments(0)).toEqual(UNAUTHORIZED);
    expect(await getPlayer()).toEqual(UNAUTHORIZED);
    expect(tournamentsDb.getRecentTournaments).not.toHaveBeenCalled();
    expect(playersDb.getPlayer).not.toHaveBeenCalled();

    loggedInAs("user");
    vi.mocked(tournamentsDb.getRecentTournaments).mockResolvedValue(
      ok([]),
    );
    vi.mocked(playersDb.getPlayer).mockResolvedValue(ok(["Alice"]));
    expect(await getRecentTournaments(10)).toEqual(ok([]));
    expect(tournamentsDb.getRecentTournaments).toHaveBeenCalledWith(10);
    expect(await getPlayer()).toEqual(ok(["Alice"]));
  });

  it("rejects malformed offsets for recent tournaments", async () => {
    loggedInAs("user");
    for (const offset of ["0", -1, 1.5, null, [0]]) {
      expect(await getRecentTournaments(offset as number)).toEqual(INVALID);
    }
    expect(tournamentsDb.getRecentTournaments).not.toHaveBeenCalled();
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
      call: () => removeTournamentPlayer(ID, "Alice"),
      db: () => removePlayerDb.removeTournamentPlayer,
    },
    {
      name: "setTournamentPlayerWithdrawn",
      call: () => setTournamentPlayerWithdrawn(ID, "Alice", true),
      db: () => withdrawalDb.setPlayerWithdrawn,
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

  it("removes the requested player from the requested tournament", async () => {
    loggedInAs("admin");
    vi.mocked(removePlayerDb.removeTournamentPlayer).mockResolvedValue(
      ok("removed"),
    );

    await removeTournamentPlayer(ID, "Alice");

    expect(removePlayerDb.removeTournamentPlayer).toHaveBeenCalledWith(
      ID,
      "Alice",
    );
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

  it("rejects malformed createTournament arguments", async () => {
    loggedInAs("admin");
    const date = new Date();
    const bad: unknown[][] = [
      ["2026-12-03", [{ type: "pools" }], "Cup"],
      [date, "pools", "Cup"],
      [date, [], "Cup"],
      [date, [{ type: "swiss" }], "Cup"],
      [date, [{ type: "pools" }], "   "],
      [date, [{ type: "pools" }], 42],
      [date, [{ type: "pools" }], "Cup", "yes"],
    ];

    for (const args of bad) {
      expect(
        await (createTournament as (...a: unknown[]) => unknown)(...args),
      ).toEqual(INVALID);
    }
    expect(addTournamentDb.createTournament).not.toHaveBeenCalled();
  });

  it("passes the tournament, fencer and flag to setPlayerWithdrawn", async () => {
    loggedInAs("admin");
    vi.mocked(withdrawalDb.setPlayerWithdrawn).mockResolvedValue(ok(false));

    await setTournamentPlayerWithdrawn(ID, "Alice", false);

    expect(withdrawalDb.setPlayerWithdrawn).toHaveBeenCalledWith(ID, "Alice", false);
  });

  it("rejects malformed setTournamentPlayerWithdrawn arguments", async () => {
    loggedInAs("admin");
    for (const args of [
      ["7", "Alice", true],
      [ID, "", true],
      [ID, "Alice", "yes"],
      [ID, "Alice", undefined],
      [-1, "Alice", true],
    ]) {
      expect(
        await (setTournamentPlayerWithdrawn as (...a: unknown[]) => unknown)(...args),
      ).toEqual(INVALID);
    }
    expect(withdrawalDb.setPlayerWithdrawn).not.toHaveBeenCalled();
  });

  it("rejects malformed removeTournamentPlayer arguments", async () => {
    loggedInAs("admin");
    for (const [id, name] of [
      ["7", "Alice"],
      [ID, ""],
      [ID, 42],
      [-1, "Alice"],
    ]) {
      expect(
        await removeTournamentPlayer(id as number, name as string),
      ).toEqual(INVALID);
    }
    expect(removePlayerDb.removeTournamentPlayer).not.toHaveBeenCalled();
  });
});
