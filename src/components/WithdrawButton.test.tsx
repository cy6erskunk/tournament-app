import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { WithdrawButton } from "./WithdrawButton";
import type { Player } from "@/types/Player";

const setTournamentPlayerWithdrawn = vi.fn();
vi.mock("@/actions/tournaments", () => ({
  setTournamentPlayerWithdrawn: (...args: unknown[]) => setTournamentPlayerWithdrawn(...args),
}));

let role: string | null = "admin";
vi.mock("@/context/UserContext", () => ({
  useUserContext: () => ({ user: role ? { role, username: "u" } : null }),
}));

const setPlayers = vi.fn();
vi.mock("@/context/TournamentContext", () => ({
  useTournamentContext: () => ({ setPlayers }),
}));

const messages = {
  Leaderboard: {
    withdrawn: "Withdrawn",
    markWithdrawn: "Mark as withdrawn",
    reinstate: "Reinstate",
    withdrawFailed: "Could not update {name}.",
  },
};

const fencer = (name: string, withdrawn: boolean): Player => ({
  player: { player_name: name, tournament_id: 7, bracket_match: null, bracket_seed: null, pool_id: null, withdrawn },
  matches: [],
});

function renderButton(player: Player) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <WithdrawButton player={player} />
    </NextIntlClientProvider>,
  );
}

describe("WithdrawButton", () => {
  beforeEach(() => {
    role = "admin";
    vi.clearAllMocks();
  });
  afterEach(() => vi.restoreAllMocks());

  it("renders nothing for a non-admin or a visitor", () => {
    role = "user";
    expect(renderButton(fencer("Ann", false)).container.innerHTML).toBe("");
    role = null;
    expect(renderButton(fencer("Ann", false)).container.innerHTML).toBe("");
  });

  it("asks for confirmation, then marks the fencer withdrawn and updates the players", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    setTournamentPlayerWithdrawn.mockResolvedValue({ success: true, value: true });
    renderButton(fencer("Ann", false));

    fireEvent.click(screen.getByRole("button", { name: "Mark as withdrawn: Ann" }));

    expect(confirm).toHaveBeenCalledWith("Mark as withdrawn: Ann?");
    await waitFor(() => expect(setPlayers).toHaveBeenCalledTimes(1));
    expect(setTournamentPlayerWithdrawn).toHaveBeenCalledWith(7, "Ann", true);

    const update = setPlayers.mock.calls[0][0] as (p: (Player | null)[]) => (Player | null)[];
    const bob = fencer("Bob", false);
    const next = update([fencer("Ann", false), bob, null]);
    expect(next[0]?.player.withdrawn).toBe(true);
    expect(next[1]).toBe(bob);
    expect(next[2]).toBeNull();
  });

  it("does nothing when the confirmation is cancelled", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderButton(fencer("Ann", false));
    fireEvent.click(screen.getByRole("button", { name: "Mark as withdrawn: Ann" }));
    expect(setTournamentPlayerWithdrawn).not.toHaveBeenCalled();
  });

  it("reinstates a withdrawn fencer without asking", async () => {
    const confirm = vi.spyOn(window, "confirm");
    setTournamentPlayerWithdrawn.mockResolvedValue({ success: true, value: false });
    renderButton(fencer("Ann", true));

    fireEvent.click(screen.getByRole("button", { name: "Reinstate: Ann" }));

    expect(confirm).not.toHaveBeenCalled();
    await waitFor(() => expect(setPlayers).toHaveBeenCalledTimes(1));
    expect(setTournamentPlayerWithdrawn).toHaveBeenCalledWith(7, "Ann", false);
    const update = setPlayers.mock.calls[0][0] as (p: (Player | null)[]) => (Player | null)[];
    expect(update([fencer("Ann", true)])[0]?.player.withdrawn).toBe(false);
  });

  it("leaves the players unchanged when the action fails", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    setTournamentPlayerWithdrawn.mockResolvedValue({ success: false, error: "nope" });
    renderButton(fencer("Ann", false));
    const button = screen.getByRole("button", { name: "Mark as withdrawn: Ann" });

    fireEvent.click(button);
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    expect(setTournamentPlayerWithdrawn).toHaveBeenCalledTimes(1);
    expect(setPlayers).not.toHaveBeenCalled();
  });

  it("re-enables the button and reports the error when the action rejects", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    // Network failure, or a stale action id after a deploy
    setTournamentPlayerWithdrawn.mockRejectedValue(new Error("Failed to fetch"));
    renderButton(fencer("Ann", false));
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Mark as withdrawn: Ann" });

    fireEvent.click(button);
    await waitFor(() => expect(alert).toHaveBeenCalledWith("Could not update Ann."));
    await waitFor(() => expect(button.disabled).toBe(false));
    expect(consoleError).toHaveBeenCalled();
    expect(setPlayers).not.toHaveBeenCalled();
  });

  it("is disabled while the request is in flight", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    let resolve!: (v: unknown) => void;
    setTournamentPlayerWithdrawn.mockReturnValue(new Promise((r) => (resolve = r)));
    renderButton(fencer("Ann", false));
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Mark as withdrawn: Ann" });

    fireEvent.click(button);
    await waitFor(() => expect(button.disabled).toBe(true));
    fireEvent.click(button);
    expect(setTournamentPlayerWithdrawn).toHaveBeenCalledTimes(1);

    resolve({ success: true, value: true });
    await waitFor(() => expect(button.disabled).toBe(false));
  });
});
