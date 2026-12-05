import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Player as PlayerRow } from "./Player";
import type { Player } from "@/types/Player";

vi.mock("@/actions/tournaments", () => ({
  removeTournamentPlayer: vi.fn(),
  setTournamentPlayerWithdrawn: vi.fn(),
}));

let role: string | null = "admin";
vi.mock("@/context/UserContext", () => ({
  useUserContext: () => ({ user: role ? { role, username: "u" } : null }),
}));

const context = {
  players: [] as (Player | null)[],
  setPlayers: vi.fn(),
  activeRound: 1,
  rounds: [{ id: 5, tournament_id: 1, round_order: 1, type: "pools" }],
};
vi.mock("@/context/TournamentContext", () => ({
  useTournamentContext: () => context,
}));

const messages = {
  Leaderboard: {
    withdrawn: "Withdrawn",
    markWithdrawn: "Mark as withdrawn",
    reinstate: "Reinstate",
    remove: "Remove",
    add: "Add",
    winShort: "V",
    lossShort: "L",
  },
};

const fencer = (name: string, withdrawn = false): Player => ({
  player: { player_name: name, tournament_id: 1, bracket_match: null, bracket_seed: null, pool_id: null, withdrawn },
  matches: [],
});

function renderRow(player: Player) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <table>
        <tbody>
          <PlayerRow
            player={player}
            nthRow={0}
            openModal={vi.fn()}
            openEditModal={vi.fn()}
            isAuthenticated={true}
          />
        </tbody>
      </table>
    </NextIntlClientProvider>,
  );
}

describe("RoundRobin/Player — withdrawn fencers", () => {
  const ann = fencer("Ann");
  const wes = fencer("Wes", true);
  const bob = fencer("Bob");

  beforeEach(() => {
    role = "admin";
    context.players = [ann, wes, bob];
  });

  it("marks a withdrawn fencer and offers no new bouts for them", () => {
    renderRow(wes);
    expect(screen.getByText("Wes").className).toContain("line-through");
    expect(screen.getByText("(Withdrawn)")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add Wes" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Wes vs\. / })).toBeNull();
    expect(screen.getByRole("button", { name: "Reinstate: Wes" })).toBeTruthy();
  });

  it("offers no bout against a withdrawn opponent", () => {
    renderRow(ann);
    expect(screen.getByText("Ann").className).not.toContain("line-through");
    expect(screen.queryByText("(Withdrawn)")).toBeNull();
    expect(screen.getByRole("button", { name: "Add Ann" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ann vs. Bob" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ann vs. Wes" })).toBeNull();
    expect(screen.getByRole("button", { name: "Mark as withdrawn: Ann" })).toBeTruthy();
  });

  it("shows no withdraw toggle to non-admins", () => {
    role = "user";
    renderRow(ann);
    expect(screen.queryByRole("button", { name: /withdrawn|Reinstate/ })).toBeNull();
  });
});
