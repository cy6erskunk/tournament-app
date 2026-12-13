import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Player as PlayerRow } from "./Player";
import type { Player } from "@/types/Player";
import { removeTournamentPlayer } from "@/actions/tournaments";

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
    removeFailed: "Could not remove {name}.",
    sessionExpired: "Session expired, log in again.",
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

function renderRow(player: Player, isAuthenticated = true, openModal = vi.fn()) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <table>
        <tbody>
          <PlayerRow
            player={player}
            nthRow={0}
            openModal={openModal}
            openEditModal={vi.fn()}
            isAuthenticated={isAuthenticated}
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

  it("offers no new bouts to a visitor who isn't logged in", () => {
    role = null;
    const openModal = vi.fn();
    const { container } = renderRow(ann, false, openModal);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    container.querySelectorAll("td").forEach((td) => fireEvent.click(td));
    expect(openModal).not.toHaveBeenCalled();
  });

  it("opens a new bout from an empty cell, but not against a withdrawn opponent", () => {
    const openModal = vi.fn();
    renderRow(ann, true, openModal);

    fireEvent.click(screen.getByRole("button", { name: "Ann vs. Bob" }).closest("td")!);
    expect(openModal).toHaveBeenCalledTimes(1);
    expect(openModal).toHaveBeenCalledWith(ann, bob);

    // Cells in column order: Ann (self), Wes, Bob; click Wes's
    const row = screen.getByText("Ann").closest("tr")!;
    const bobCell = screen.getByRole("button", { name: "Ann vs. Bob" }).closest("td")!;
    const wesCell = bobCell.previousElementSibling as HTMLElement;
    expect(row.contains(wesCell)).toBe(true);
    fireEvent.click(wesCell);
    expect(openModal).toHaveBeenCalledTimes(1);
  });
});

describe("RoundRobin/Player — removing a fencer", () => {
  const ann = fencer("Ann");
  const bob: Player = {
    ...fencer("Bob"),
    matches: [
      { id: 1, match: 1, player1: "Ann", player2: "Bob", player1_hits: 5, player2_hits: 3, winner: "Ann", tournament_id: 1, round_id: 5 },
      { id: 2, match: 2, player1: "Cid", player2: "Ann", player1_hits: 5, player2_hits: 1, winner: "Cid", tournament_id: 1, round_id: 5 },
      { id: 3, match: 3, player1: "Bob", player2: "Cid", player1_hits: 2, player2_hits: 5, winner: "Cid", tournament_id: 1, round_id: 5 },
    ] as Player["matches"],
  };
  const remove = vi.mocked(removeTournamentPlayer);

  beforeEach(() => {
    role = "admin";
    context.players = [ann, bob];
    context.setPlayers.mockReset();
    remove.mockReset();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(window, "alert").mockImplementation(() => {});
  });

  function clickRemove() {
    renderRow(ann);
    fireEvent.click(screen.getByRole("button", { name: "Remove Ann" }));
  }

  it("removes the fencer and their bouts from the page once the server deletes them", async () => {
    remove.mockResolvedValue({ success: true, value: "ok" });
    clickRemove();

    await waitFor(() => expect(context.setPlayers).toHaveBeenCalledTimes(1));
    expect(window.confirm).toHaveBeenCalledWith("Remove Ann?");
    expect(remove).toHaveBeenCalledWith(1, "Ann");
    expect(window.alert).not.toHaveBeenCalled();
    const update = context.setPlayers.mock.calls[0][0] as (p: (Player | null)[]) => (Player | null)[];
    // Bouts with Ann on either side go; Bob vs. Cid stays
    expect(update([ann, null, bob])).toEqual([{ player: bob.player, matches: [bob.matches[2]] }]);
  });

  it("keeps the fencer on the page and reports the error when the delete fails", async () => {
    remove.mockResolvedValue({ success: false, error: "Error deleting player" });
    clickRemove();

    await waitFor(() => expect(window.alert).toHaveBeenCalledWith("Could not remove Ann."));
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(context.setPlayers).not.toHaveBeenCalled();
  });

  it("keeps the fencer on the page and reports the error when the call rejects", async () => {
    // Network failure, or a stale action id after a deploy
    remove.mockRejectedValue(new Error("Failed to fetch"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    clickRemove();

    await waitFor(() => expect(window.alert).toHaveBeenCalledWith("Could not remove Ann."));
    expect(context.setPlayers).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("asks an admin whose session expired to log in again, and keeps the fencer", async () => {
    remove.mockResolvedValue({ success: false, error: "Unauthorized" });
    clickRemove();

    await waitFor(() => expect(window.alert).toHaveBeenCalledWith("Session expired, log in again."));
    expect(context.setPlayers).not.toHaveBeenCalled();
  });

  it("does nothing when the admin cancels", () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    clickRemove();
    expect(remove).not.toHaveBeenCalled();
    expect(context.setPlayers).not.toHaveBeenCalled();
  });
});
