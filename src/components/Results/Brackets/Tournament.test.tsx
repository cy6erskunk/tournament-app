import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, waitFor } from "@testing-library/react";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import Tournament from "./Tournament";
import type { Player } from "@/types/Player";

// ── Mock dependencies ───────────────────────────────────────────────────────

vi.mock("@/actions/tournaments", () => ({
  getTournamentsForSeeding: vi
    .fn()
    .mockResolvedValue({ success: true, value: [] }),
}));

const mockUseUserContext = vi.fn<
  () => {
    user: { role: string; username: string } | null;
    setUser: ReturnType<typeof vi.fn>;
  }
>(() => ({ user: null, setUser: vi.fn() }));
vi.mock("@/context/UserContext", () => ({
  useUserContext: () => mockUseUserContext(),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ locale: "en", id: "1" }),
}));

vi.mock("@/components/Results/Title", () => ({
  TournamentTitle: () => <span>Test Tournament</span>,
}));

// RoundNav just displays navigation — not under test here
vi.mock("@/components/rounds", () => ({
  default: () => null,
}));

// Prevent Modal/AddMatch from rendering and pulling in more context deps
vi.mock("@/components/modal", () => ({
  default: ({
    children,
    isOpen,
  }: {
    children: React.ReactNode;
    isOpen: boolean;
  }) => (isOpen ? <div>{children}</div> : null),
}));

vi.mock("@/components/newmatch", () => ({
  default: () => null,
}));

const mockUseTournamentContext = vi.fn();
vi.mock("@/context/TournamentContext", () => ({
  useTournamentContext: () => mockUseTournamentContext(),
}));

// ── Translation messages ────────────────────────────────────────────────────

const messages = {
  Brackets: {
    selectseed: "Select a tournament to seed from",
    noRRtournamentsfound: "No tournaments found",
    seedFromPools: "Seed bracket from pools round",
    boutsUnfenced: "Not all pool bouts have been fenced yet: {bouts}.",
    seedFailed: "Seeding failed.",
  },
  Leaderboard: {
    withdrawn: "Withdrawn",
    markWithdrawn: "Mark as withdrawn",
    reinstate: "Reinstate",
  },
  NewMatch: {
    match: "Match",
    title: "Round",
    player1: "Player 1",
    player2: "Player 2",
    points: "Points",
    submit: "Submit",
    back: "Back",
    selectbothplayers: "Select both players",
    duplicateplayers: "Duplicate players",
    selectwinnerfordraw: "Select winner for draw",
    notournamentfound: "No tournament found",
    addmatchfailed: "Add match failed",
    matchexists1: "Match between",
    matchexists2: "already exists for round",
    unexpectederror: "Unexpected error",
    noplayers: "No players",
    tournament: "Tournament",
    generating: "Generating...",
    generateQR: "Generate QR",
    generateNew: "Generate new",
    done: "Done",
  },
};

// ── Test data ───────────────────────────────────────────────────────────────

const baseMatchFields = {
  tournament_id: 1,
  submitted_by_token: null,
  submitted_at: null,
};

/**
 * Round played in elimination round 1 (rounds-table id 10, round_order 2).
 * Alice wins 5-3.
 */
const elim1Match = {
  ...baseMatchFields,
  id: 1,
  player1: "Alice",
  player2: "Bob",
  player1_hits: 5,
  player2_hits: 3,
  winner: "Alice",
  match: 1,
  round_id: 10,
};

/**
 * Round played in elimination round 2 (rounds-table id 11, round_order 3).
 * Bob wins 2-7.
 */
const elim2Match = {
  ...baseMatchFields,
  id: 2,
  player1: "Alice",
  player2: "Bob",
  player1_hits: 2,
  player2_hits: 7,
  winner: "Bob",
  match: 1,
  round_id: 11,
};

const alice: Player = {
  player: {
    player_name: "Alice",
    tournament_id: 1,
    bracket_match: null,
    bracket_seed: null,
    pool_id: null,
    withdrawn: false,
  },
  matches: [elim1Match, elim2Match],
};

const bob: Player = {
  player: {
    player_name: "Bob",
    tournament_id: 1,
    bracket_match: null,
    bracket_seed: null,
    pool_id: null,
    withdrawn: false,
  },
  matches: [elim1Match, elim2Match],
};

const twoEliminationRounds = [
  { id: 10, tournament_id: 1, round_order: 2, type: "elimination" },
  { id: 11, tournament_id: 1, round_order: 3, type: "elimination" },
];

const baseTournamentContext = {
  tournament: {
    id: 1,
    name: "Test Tournament",
    date: new Date(),
  },
  setTournament: vi.fn(),
  players: [alice, bob] as (Player | null)[],
  setPlayers: vi.fn(),
  pools: [],
  setPools: vi.fn(),
  loading: false,
  setLoading: vi.fn(),
  setActiveRound: vi.fn(),
  hidden: false,
  setHidden: vi.fn(),
  rounds: twoEliminationRounds,
  setRounds: vi.fn(),
};

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Brackets/Tournament — multi-elimination round switching", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows Alice as winner when first elimination round (round_id=10) is active", () => {
    mockUseTournamentContext.mockReturnValue({
      ...baseTournamentContext,
      activeRound: 2, // maps to rounds-table row with id=10
    });

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>,
    );

    // Alice wins in elim1Match → Bob is the loser and gets line-through
    expect(screen.getByText("Bob").className).toContain("line-through");
    expect(screen.getByText("Alice").className).not.toContain("line-through");
  });

  it("shows Bob as winner when second elimination round (round_id=11) is active", () => {
    mockUseTournamentContext.mockReturnValue({
      ...baseTournamentContext,
      activeRound: 3, // maps to rounds-table row with id=11
    });

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>,
    );

    // Bob wins in elim2Match → Alice is the loser and gets line-through
    expect(screen.getByText("Alice").className).toContain("line-through");
    expect(screen.getByText("Bob").className).not.toContain("line-through");
  });

  it("does not filter matches for a single elimination round (legacy fallback)", () => {
    // With only one elimination round, round_id filtering is skipped so legacy
    // tournaments (round_id = null) continue to work.
    mockUseTournamentContext.mockReturnValue({
      ...baseTournamentContext,
      activeRound: 1,
      rounds: [{ id: 10, tournament_id: 1, round_order: 1, type: "elimination" }],
    });

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>,
    );

    // Both players appear in the bracket without errors
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getByText("Bob")).toBeTruthy();
  });

  it("falls back to all matches when no matches have the active round_id (legacy data with multiple elimination rounds)", () => {
    // Matches exist but all have round_id = null (migrated before Step 4).
    // The bracket should not go blank.
    const legacyAlice: Player = {
      player: { ...alice.player },
      matches: [{ ...elim1Match, round_id: null }],
    };
    const legacyBob: Player = {
      player: { ...bob.player },
      matches: [{ ...elim1Match, round_id: null }],
    };

    mockUseTournamentContext.mockReturnValue({
      ...baseTournamentContext,
      activeRound: 2, // round_id=10, but no matches carry it
      players: [legacyAlice, legacyBob],
    });

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>,
    );

    // Both players should still appear (fallback to unfiltered)
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getByText("Bob")).toBeTruthy();
  });

  it("renders an empty bracket when there are no players", () => {
    mockUseTournamentContext.mockReturnValue({
      ...baseTournamentContext,
      activeRound: 2,
      players: [],
    });

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>,
    );

    // No player cells should appear
    expect(screen.queryByText("Alice")).toBeNull();
    expect(screen.queryByText("Bob")).toBeNull();
  });
});

// ── Seed-from-pools tests ───────────────────────────────────────────────────

const adminUser = { user: { role: "admin", username: "admin" }, setUser: vi.fn() };

const poolsRound = { id: 5, tournament_id: 1, round_order: 1, type: "pools" };
const elimRound = { id: 6, tournament_id: 1, round_order: 2, type: "elimination" };

const poolMatch = {
  ...{ tournament_id: 1, submitted_by_token: null, submitted_at: null },
  id: 99,
  player1: "Alice",
  player2: "Bob",
  player1_hits: 5,
  player2_hits: 2,
  winner: "Alice",
  match: 1,
  round_id: 5,
};

const aliceWithPoolMatch: Player = {
  player: { player_name: "Alice", tournament_id: 1, bracket_match: null, bracket_seed: null, pool_id: null, withdrawn: false },
  matches: [poolMatch],
};
const bobWithPoolMatch: Player = {
  player: { player_name: "Bob", tournament_id: 1, bracket_match: null, bracket_seed: null, pool_id: null, withdrawn: false },
  matches: [poolMatch],
};

describe("Brackets/Tournament — seed from pools round", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseUserContext.mockReturnValue({ user: null, setUser: vi.fn() });
  });

  it("shows 'seed from pools' button when admin views unseeded elimination round that follows a pools round", () => {
    mockUseTournamentContext.mockReturnValue({
      ...baseTournamentContext,
      activeRound: 2,
      rounds: [poolsRound, elimRound],
      players: [aliceWithPoolMatch, bobWithPoolMatch],
    });
    mockUseUserContext.mockReturnValue(adminUser);

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>,
    );

    expect(screen.getByText("Seed bracket from pools round")).toBeTruthy();
  });

  it("does not show 'seed from pools' button when players are already seeded", () => {
    mockUseTournamentContext.mockReturnValue({
      ...baseTournamentContext,
      activeRound: 2,
      rounds: [poolsRound, elimRound],
      players: [
        { ...aliceWithPoolMatch, player: { ...aliceWithPoolMatch.player, bracket_seed: 1 } },
        { ...bobWithPoolMatch, player: { ...bobWithPoolMatch.player, bracket_seed: 2 } },
      ],
    });
    mockUseUserContext.mockReturnValue(adminUser);

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>,
    );

    expect(screen.queryByText("Seed bracket from pools round")).toBeNull();
  });

  it("does not show 'seed from pools' button for non-admin users", () => {
    mockUseTournamentContext.mockReturnValue({
      ...baseTournamentContext,
      activeRound: 2,
      rounds: [poolsRound, elimRound],
      players: [aliceWithPoolMatch, bobWithPoolMatch],
    });

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>,
    );

    expect(screen.queryByText("Seed bracket from pools round")).toBeNull();
  });

  it("does not show 'seed from pools' button when the active round has no preceding pools round", () => {
    mockUseTournamentContext.mockReturnValue({
      ...baseTournamentContext,
      activeRound: 2,
      rounds: twoEliminationRounds,
      players: [alice, bob],
    });
    mockUseUserContext.mockReturnValue(adminUser);

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>,
    );

    expect(screen.queryByText("Seed bracket from pools round")).toBeNull();
  });

  it("calls the seed-from-pools endpoint and updates context players when button is clicked", async () => {
    const setPlayers = vi.fn();
    const setLoading = vi.fn();
    mockUseTournamentContext.mockReturnValue({
      ...baseTournamentContext,
      activeRound: 2,
      rounds: [poolsRound, elimRound],
      players: [aliceWithPoolMatch, bobWithPoolMatch],
      setPlayers,
      setLoading,
    });
    mockUseUserContext.mockReturnValue(adminUser);

    const seededPlayers = [
      { ...aliceWithPoolMatch, player: { ...aliceWithPoolMatch.player, bracket_seed: 1, bracket_match: 1 } },
      { ...bobWithPoolMatch, player: { ...bobWithPoolMatch.player, bracket_seed: 2, bracket_match: 1 } },
    ];

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: vi.fn().mockResolvedValue(JSON.stringify(seededPlayers)),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>,
    );

    fireEvent.click(screen.getByText("Seed bracket from pools round"));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/tournament/1/seed-from-pools/${poolsRound.id}`,
        { method: "POST" },
      );
      expect(setPlayers).toHaveBeenCalledWith(seededPlayers);
    });
  });

  it.each([
    [
      "lists the pool bouts still to fence",
      409,
      JSON.stringify({ error: "Pool bouts not fenced yet", unfenced: [["Alice", "Bob"], ["Bob", "Cid"]] }),
      "Not all pool bouts have been fenced yet: Alice–Bob, Bob–Cid.",
    ],
    ["says seeding failed for any other refusal", 409, "Tournament already seeded", "Seeding failed."],
    ["says seeding failed for a JSON body without bouts", 500, "null", "Seeding failed."],
  ])("when seeding is refused, %s", async (_label, status, body, message) => {
    const setPlayers = vi.fn();
    const setLoading = vi.fn();
    mockUseTournamentContext.mockReturnValue({
      ...baseTournamentContext,
      activeRound: 2,
      rounds: [poolsRound, elimRound],
      players: [aliceWithPoolMatch, bobWithPoolMatch],
      setPlayers,
      setLoading,
    });
    mockUseUserContext.mockReturnValue(adminUser);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status, text: vi.fn().mockResolvedValue(body) }),
    );

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(screen.getByText("Seed bracket from pools round"));

    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(setPlayers).not.toHaveBeenCalled();
    expect(setLoading).toHaveBeenLastCalledWith(false);
  });

  it("clears an earlier refusal when seeding is tried again", async () => {
    mockUseTournamentContext.mockReturnValue({
      ...baseTournamentContext,
      activeRound: 2,
      rounds: [poolsRound, elimRound],
      players: [aliceWithPoolMatch, bobWithPoolMatch],
      setPlayers: vi.fn(),
      setLoading: vi.fn(),
    });
    mockUseUserContext.mockReturnValue(adminUser);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        text: vi.fn().mockResolvedValue(
          JSON.stringify({ error: "Pool bouts not fenced yet", unfenced: [["Alice", "Bob"]] }),
        ),
      })
      // The retry fails without a response: no stale reason stays on screen
      .mockRejectedValueOnce(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>,
    );
    const button = screen.getByText("Seed bracket from pools round");

    fireEvent.click(button);
    await screen.findByRole("alert");

    fireEvent.click(button);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    consoleError.mockRestore();
  });

  // ── Visibility edge cases ──

  function renderSeedView(overrides: Record<string, unknown>) {
    mockUseTournamentContext.mockReturnValue({
      ...baseTournamentContext,
      activeRound: 2,
      rounds: [poolsRound, elimRound],
      players: [aliceWithPoolMatch, bobWithPoolMatch],
      ...overrides,
    });
    mockUseUserContext.mockReturnValue(adminUser);
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>,
    );
    return screen.queryByText("Seed bracket from pools round");
  }

  it("shows an empty bracket until the elimination round is seeded from the pools round", () => {
    renderSeedView({});
    expect(screen.queryByText("Alice")).toBeNull();
    expect(screen.queryByText("Bob")).toBeNull();
  });

  it("shows the bracket once players are seeded", () => {
    renderSeedView({
      players: [
        { ...aliceWithPoolMatch, player: { ...aliceWithPoolMatch.player, bracket_match: 1, bracket_seed: 1 } },
        { ...bobWithPoolMatch, player: { ...bobWithPoolMatch.player, bracket_match: 1, bracket_seed: 2 } },
      ],
    });
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getByText("Bob")).toBeTruthy();
  });

  it("does not offer seeding from another tournament when a pools round precedes the elimination round", () => {
    renderSeedView({ players: [] });
    expect(screen.queryByText("Select a tournament to seed from")).toBeNull();
  });

  it("still offers seeding from another tournament for an elimination-only tournament with no players", () => {
    renderSeedView({ players: [], rounds: [{ id: 6, tournament_id: 1, round_order: 1, type: "elimination" }], activeRound: 1 });
    expect(screen.getByText("Select a tournament to seed from")).toBeTruthy();
  });

  it("still offers it when the pools round comes after the only elimination round", () => {
    const elimFirst = { id: 6, tournament_id: 1, round_order: 1, type: "elimination" };
    const poolsLater = { id: 5, tournament_id: 1, round_order: 2, type: "pools" };
    renderSeedView({ players: [], rounds: [elimFirst, poolsLater], activeRound: 1 });
    expect(screen.getByText("Select a tournament to seed from")).toBeTruthy();
  });

  it("still offers it for a tournament of two elimination rounds", () => {
    renderSeedView({ players: [], rounds: twoEliminationRounds, activeRound: 2 });
    expect(screen.getByText("Select a tournament to seed from")).toBeTruthy();
  });

  it("still offers it when pools rounds are followed only by pools rounds", () => {
    const pools1 = { id: 5, tournament_id: 1, round_order: 1, type: "pools" };
    const pools2 = { id: 7, tournament_id: 1, round_order: 2, type: "pools" };
    renderSeedView({ players: [], rounds: [pools1, pools2], activeRound: 2 });
    expect(screen.getByText("Select a tournament to seed from")).toBeTruthy();
  });

  it("hides it as soon as rounds change so that an elimination round follows pools", () => {
    const elim1 = { id: 6, tournament_id: 1, round_order: 1, type: "elimination" };
    const ctx = { ...baseTournamentContext, players: [], activeRound: 1 };
    mockUseUserContext.mockReturnValue(adminUser);
    mockUseTournamentContext.mockReturnValue({ ...ctx, rounds: [elim1] });
    const view = () => (
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>
    );
    const { rerender } = render(view());
    expect(screen.getByText("Select a tournament to seed from")).toBeTruthy();

    mockUseTournamentContext.mockReturnValue({
      ...ctx,
      rounds: [
        elim1,
        { id: 5, tournament_id: 1, round_order: 2, type: "pools" },
        { id: 7, tournament_id: 1, round_order: 3, type: "elimination" },
      ],
    });
    rerender(view());
    expect(screen.queryByText("Select a tournament to seed from")).toBeNull();
  });

  it("does not offer it on any round once an elimination round follows a pools round", () => {
    const rounds = [
      { id: 6, tournament_id: 1, round_order: 1, type: "elimination" },
      { id: 5, tournament_id: 1, round_order: 2, type: "pools" },
      { id: 7, tournament_id: 1, round_order: 3, type: "elimination" },
    ];
    renderSeedView({ players: [], rounds, activeRound: 1 });
    expect(screen.queryByText("Select a tournament to seed from")).toBeNull();
  });

  it("updates the bracket when switching from an elimination-only round to one after pools", () => {
    const rounds = [
      { id: 6, tournament_id: 1, round_order: 1, type: "elimination" },
      { id: 5, tournament_id: 1, round_order: 2, type: "pools" },
      { id: 7, tournament_id: 1, round_order: 3, type: "elimination" },
    ];
    const ctx = {
      ...baseTournamentContext,
      rounds,
      players: [aliceWithPoolMatch, bobWithPoolMatch],
    };
    mockUseUserContext.mockReturnValue(adminUser);
    mockUseTournamentContext.mockReturnValue({ ...ctx, activeRound: 1 });
    const { rerender } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>,
    );
    // Round 1 has no preceding pools round: drawn from the player list
    expect(screen.getByText("Alice")).toBeTruthy();

    mockUseTournamentContext.mockReturnValue({ ...ctx, activeRound: 3 });
    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>,
    );
    // Round 3 follows the pools round and is unseeded: empty bracket
    expect(screen.queryByText("Alice")).toBeNull();
    expect(screen.getByText("Seed bracket from pools round")).toBeTruthy();
  });

  it("does not show the button when the active round is itself a pools round", () => {
    const pools2 = { id: 7, tournament_id: 1, round_order: 2, type: "pools" };
    expect(renderSeedView({ rounds: [poolsRound, pools2] })).toBeNull();
  });

  it("does not show the button when the only pools round comes after the active elimination round", () => {
    const elimFirst = { id: 6, tournament_id: 1, round_order: 1, type: "elimination" };
    const poolsLater = { id: 5, tournament_id: 1, round_order: 2, type: "pools" };
    expect(renderSeedView({ activeRound: 1, rounds: [elimFirst, poolsLater] })).toBeNull();
  });

  it("does not show the button when any player is already seeded", () => {
    expect(
      renderSeedView({
        players: [
          { ...aliceWithPoolMatch, player: { ...aliceWithPoolMatch.player, bracket_seed: 1 } },
          bobWithPoolMatch,
        ],
      }),
    ).toBeNull();
  });

  // ── Click behaviour ──

  function stubFetch(impl: () => Promise<unknown>) {
    const fetchMock = vi.fn().mockImplementation(impl);
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("seeds from the most recent preceding pools round", async () => {
    const pools1 = { id: 5, tournament_id: 1, round_order: 1, type: "pools" };
    const pools2 = { id: 7, tournament_id: 1, round_order: 2, type: "pools" };
    const elim3 = { id: 8, tournament_id: 1, round_order: 3, type: "elimination" };
    const fetchMock = stubFetch(() =>
      Promise.resolve({ ok: true, text: () => Promise.resolve("[]") }),
    );

    fireEvent.click(renderSeedView({ activeRound: 3, rounds: [pools1, pools2, elim3] })!);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/tournament/1/seed-from-pools/7", {
        method: "POST",
      });
    });
  });

  it("sets loading on, then off, around a successful request", async () => {
    const setLoading = vi.fn();
    const setPlayers = vi.fn();
    stubFetch(() => Promise.resolve({ ok: true, text: () => Promise.resolve("[]") }));

    fireEvent.click(renderSeedView({ setLoading, setPlayers })!);

    await waitFor(() => expect(setLoading).toHaveBeenCalledTimes(2));
    expect(setLoading.mock.calls).toEqual([[true], [false]]);
    expect(setPlayers).toHaveBeenCalledWith([]);
  });

  it.each([
    ["the response is not ok", () => Promise.resolve({ ok: false, text: () => Promise.resolve("nope") })],
    ["the body is not JSON", () => Promise.resolve({ ok: true, text: () => Promise.resolve("not json") })],
    ["fetch rejects", () => Promise.reject(new Error("network down"))],
  ])("leaves players unchanged and stops loading when %s", async (_label, impl) => {
    const setLoading = vi.fn();
    const setPlayers = vi.fn();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    stubFetch(impl);

    fireEvent.click(renderSeedView({ setLoading, setPlayers })!);

    await waitFor(() => expect(setLoading).toHaveBeenLastCalledWith(false));
    expect(setLoading).toHaveBeenNthCalledWith(1, true);
    expect(setPlayers).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("does nothing when clicked while already loading", () => {
    const setLoading = vi.fn();
    const fetchMock = stubFetch(() => Promise.resolve({ ok: true, text: () => Promise.resolve("[]") }));

    fireEvent.click(renderSeedView({ loading: true, setLoading })!);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(setLoading).not.toHaveBeenCalled();
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Brackets/Tournament — withdrawn fencers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseUserContext.mockReturnValue({ user: null, setUser: vi.fn() });
  });

  const fencer = (
    name: string,
    bracket_match: number,
    bracket_seed: number,
    withdrawn = false,
    matches: Player["matches"] = [],
  ): Player => ({
    player: { player_name: name, tournament_id: 1, bracket_match, bracket_seed, pool_id: null, withdrawn },
    matches,
  });

  const bout = (id: number, match: number, p1: string, p2: string, winner: string) => ({
    ...baseMatchFields,
    id,
    player1: p1,
    player2: p2,
    player1_hits: winner === p1 ? 5 : 2,
    player2_hits: winner === p2 ? 5 : 2,
    winner,
    match,
    round_id: 10,
  });

  // Four seeded fencers: Ann–Dan in bracket match 1, Bea–Cid in match 2
  function renderBracket(players: Player[]) {
    mockUseTournamentContext.mockReturnValue({
      ...baseTournamentContext,
      players,
      activeRound: 1,
      rounds: [{ id: 10, tournament_id: 1, round_order: 1, type: "elimination" }],
    });
    return render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <Tournament />
      </NextIntlClientProvider>,
    );
  }

  const names = (name: string) => screen.queryAllByText(name);

  it("advances the opponent of a withdrawn fencer by walkover", () => {
    renderBracket([
      fencer("Ann", 1, 1),
      fencer("Dan", 1, 4, true),
      fencer("Bea", 2, 2),
      fencer("Cid", 2, 3),
    ]);
    // Ann appears in her first bout and again in the final
    expect(names("Ann")).toHaveLength(2);
    expect(names("Dan")).toHaveLength(1);
    expect(names("Dan")[0].className).toContain("line-through");
    expect(screen.getAllByText("(Withdrawn)")).toHaveLength(1);
  });

  it("lets a bout already fenced stand even if the winner withdrew afterwards", () => {
    const fenced = bout(1, 1, "Ann", "Dan", "Dan");
    renderBracket([
      fencer("Ann", 1, 1, false, [fenced]),
      fencer("Dan", 1, 4, true, [fenced]),
      fencer("Bea", 2, 2),
      fencer("Cid", 2, 3),
    ]);
    expect(names("Dan")).toHaveLength(2);
    expect(names("Ann")).toHaveLength(1);
    // Ann lost the bout: her box isn't drawn as a walkover win
    expect(names("Ann")[0].closest(".rounded-md")!.className).not.toContain("bg-green-500");
  });

  it("advances the winner of a fenced bout", () => {
    const fenced = bout(1, 1, "Ann", "Dan", "Ann");
    renderBracket([
      fencer("Ann", 1, 1, false, [fenced]),
      fencer("Dan", 1, 4, false, [fenced]),
      fencer("Bea", 2, 2),
      fencer("Cid", 2, 3),
    ]);
    expect(names("Ann")).toHaveLength(2);
    expect(names("Dan")).toHaveLength(1);
  });

  it("advances nobody from an unplayed bout when nobody has withdrawn", () => {
    renderBracket([
      fencer("Ann", 1, 1),
      fencer("Dan", 1, 4),
      fencer("Bea", 2, 2),
      fencer("Cid", 2, 3),
    ]);
    expect(names("Ann")).toHaveLength(1);
    expect(names("Dan")).toHaveLength(1);
  });

  it("draws the walkover winner as the winner of the bout", () => {
    renderBracket([
      fencer("Ann", 1, 1),
      fencer("Dan", 1, 4, true),
      fencer("Bea", 2, 2),
      fencer("Cid", 2, 3),
    ]);
    const box = (el: HTMLElement) => el.closest(".rounded-md")!.className;
    // Ann's first-round box is green; Dan's isn't; Bea and Cid have not fenced
    expect(box(names("Ann")[0])).toContain("bg-green-500");
    expect(box(names("Dan")[0])).not.toContain("bg-green-500");
    expect(box(names("Bea")[0])).not.toContain("bg-green-500");
    expect(box(names("Cid")[0])).not.toContain("bg-green-500");
  });

  it("draws a fencer with a bye as the winner, unless they have withdrawn", () => {
    const box = (el: HTMLElement) => el.closest(".rounded-md")!.className;
    const { unmount } = renderBracket([fencer("Ann", 1, 1), fencer("Bea", 2, 2), fencer("Cid", 2, 3)]);
    expect(box(names("Ann")[0])).toContain("bg-green-500");
    unmount();
    renderBracket([fencer("Ann", 1, 1, true), fencer("Bea", 2, 2), fencer("Cid", 2, 3)]);
    expect(box(names("Ann")[0])).not.toContain("bg-green-500");
  });

  it("never draws an empty slot as the winner", () => {
    // Ann has a bye in round 1 and waits for the Bea–Cid winner in round 2:
    // only her round-1 box is green, not the empty boxes next to her
    const { container } = renderBracket([fencer("Ann", 1, 1), fencer("Bea", 2, 2), fencer("Cid", 2, 3)]);
    const green = container.querySelectorAll(".bg-green-500");
    expect(green).toHaveLength(1);
    expect(green[0]).toBe(names("Ann")[0].closest(".rounded-md"));
  });

  it("draws a bye after round 1 as a win, but not a slot still waiting for its opponent", () => {
    // Ann withdrew with a round-1 bye, so Bea (who beat Cid) has a bye in
    // round 2, then waits in round 3 for the other half of the bracket
    const bc = bout(1, 2, "Bea", "Cid", "Bea");
    renderBracket([
      fencer("Ann", 1, 1, true),
      fencer("Bea", 2, 4, false, [bc]),
      fencer("Cid", 2, 5, false, [bc]),
      fencer("Eli", 3, 2),
      fencer("Fay", 3, 7),
      fencer("Gus", 4, 3),
      fencer("Hal", 4, 6),
    ]);
    const box = (el: HTMLElement) => el.closest(".rounded-md")!.className;
    const [round1, round2, round3] = names("Bea");
    expect(box(round1)).toContain("bg-green-500");
    expect(box(round2)).toContain("bg-green-500");
    expect(box(round3)).not.toContain("bg-green-500");
  });

  it("gives the next opponent a bye when both fencers of a bout have withdrawn", () => {
    // Ann and Dan both withdrew: the Bea–Cid winner has nobody to meet in the final
    // (8 slots: the empty bracket match 3/4 pairs keep the bracket at 3 rounds)
    const bc = bout(1, 2, "Bea", "Cid", "Bea");
    renderBracket([
      fencer("Ann", 1, 1, true),
      fencer("Dan", 1, 8, true),
      fencer("Bea", 2, 4, false, [bc]),
      fencer("Cid", 2, 5, false, [bc]),
      fencer("Eli", 3, 2),
      fencer("Fay", 3, 7),
      fencer("Gus", 4, 3),
      fencer("Hal", 4, 6),
    ]);
    // Bea: first round, then a bye into round 3 (semi-final winner slot)
    expect(names("Bea")).toHaveLength(3);
  });

  it("gives the next opponent a bye when a fencer with a bye has withdrawn", () => {
    const bc = bout(1, 2, "Bea", "Cid", "Bea");
    renderBracket([
      fencer("Ann", 1, 1, true),
      fencer("Bea", 2, 4, false, [bc]),
      fencer("Cid", 2, 5, false, [bc]),
      fencer("Eli", 3, 2),
      fencer("Fay", 3, 7),
      fencer("Gus", 4, 3),
      fencer("Hal", 4, 6),
    ]);
    expect(names("Ann")).toHaveLength(1);
    expect(names("Bea")).toHaveLength(3);
  });

  // 16 fencers, 4 rounds, bracket match n is letter n (A1/A2, B1/B2, ...).
  // C1 beats C2 and D1 beats D2 in round 1, then C1 beats D1 in round 2.
  // Returns how many times C1 is drawn: 3 if they wait in round 3 for the
  // A/B side to be decided, 4 if that side is empty and they get a bye.
  function c1Draws(withdrawn: string[]) {
    const c = bout(1, 3, "C1", "C2", "C1");
    const d = bout(2, 4, "D1", "D2", "D1");
    const cd = bout(3, 2, "C1", "D1", "C1");
    const matchesOf: Record<string, Player["matches"]> = {
      C1: [c, cd], C2: [c], D1: [d, cd], D2: [d],
    };
    const players = ["A", "B", "C", "D", "E", "F", "G", "H"].flatMap((letter, i) =>
      [1, 2].map((n) => {
        const name = `${letter}${n}`;
        return fencer(name, i + 1, n === 1 ? i + 1 : 16 - i, withdrawn.includes(name), matchesOf[name] ?? []);
      }),
    );
    renderBracket(players);
    return names("C1").length;
  }

  it("keeps a slot pending while both bouts feeding it are unplayed", () => {
    expect(c1Draws([])).toBe(3);
  });

  it("keeps a slot pending while one bout feeding it is unplayed and the other is empty", () => {
    expect(c1Draws(["B1", "B2"])).toBe(3);
  });

  it("empties a slot when both bouts feeding it are empty", () => {
    expect(c1Draws(["A1", "A2", "B1", "B2"])).toBe(4);
  });

  it("advances nobody when both fencers have withdrawn", () => {
    renderBracket([
      fencer("Ann", 1, 1, true),
      fencer("Dan", 1, 4, true),
      fencer("Bea", 2, 2),
      fencer("Cid", 2, 3),
    ]);
    expect(names("Ann")).toHaveLength(1);
    expect(names("Dan")).toHaveLength(1);
    // Neither wins by walkover
    expect(names("Ann")[0].closest(".rounded-md")!.className).not.toContain("bg-green-500");
    expect(names("Dan")[0].closest(".rounded-md")!.className).not.toContain("bg-green-500");
  });

  it("does not advance a withdrawn fencer who has a bye", () => {
    renderBracket([
      fencer("Ann", 1, 1, true),
      fencer("Bea", 2, 2),
      fencer("Cid", 2, 3),
    ]);
    expect(names("Ann")).toHaveLength(1);
  });

  it("still advances a fencer with a bye who has not withdrawn", () => {
    renderBracket([
      fencer("Ann", 1, 1),
      fencer("Bea", 2, 2),
      fencer("Cid", 2, 3),
    ]);
    expect(names("Ann")).toHaveLength(2);
  });

  it("does not offer to enter the result of a bout against a withdrawn fencer", () => {
    mockUseUserContext.mockReturnValue({
      user: { role: "admin", username: "admin" },
      setUser: vi.fn(),
    });
    const { container } = renderBracket([
      fencer("Ann", 1, 1),
      fencer("Dan", 1, 4, true),
      fencer("Bea", 2, 2),
      fencer("Cid", 2, 3),
    ]);
    const withoutWithdrawal = renderBracket([
      fencer("Ann", 1, 1),
      fencer("Dan", 1, 4),
      fencer("Bea", 2, 2),
      fencer("Cid", 2, 3),
    ]).container;
    // Unplayed bouts with both fencers present get an add button; Ann–Dan doesn't
    const addButtons = (c: HTMLElement) => c.querySelectorAll("svg").length;
    expect(addButtons(container)).toBe(addButtons(withoutWithdrawal) - 1);
    // And the admin sees a reinstate toggle for Dan
    expect(screen.getAllByRole("button", { name: "Reinstate: Dan" })).toHaveLength(1);
  });
});
