// A rejected async event handler is not caught by React: each of these
// handlers must clear its loading flag and tell the user (issue #465)
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "@/languages/en.json";
import type { ReactNode } from "react";
import { createTournament, getRecentTournaments } from "@/actions/tournaments";
import { logout } from "@/actions/auth";
import SelectTournament from "./selectTournament";
import NewTournament from "./newTournament";
import Navbar from "./navbar";
import BulkPlayerEntry from "./BulkPlayerEntry";
import NewPlayer from "./newplayer";
import { TournamentTitle } from "./Results/Title";

vi.mock("@/actions/tournaments", () => ({
  getRecentTournaments: vi.fn(),
  createTournament: vi.fn(),
}));
vi.mock("@/actions/auth", () => ({ logout: vi.fn() }));

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const setUser = vi.fn();
vi.mock("@/context/UserContext", () => ({
  useUserContext: () => ({ user: { username: "admin", role: "admin" }, setUser }),
}));

const tournamentContext = {
  tournament: {
    id: 1,
    name: "Spring Open",
    require_submitter_identity: false,
    public_results: false,
  },
  setTournament: vi.fn(),
  players: [] as unknown[],
  setPlayers: vi.fn(),
  loading: false,
};
vi.mock("@/context/TournamentContext", () => ({
  useTournamentContext: () => tournamentContext,
}));

vi.mock("./languages", () => ({ default: () => null }));

const withIntl = (ui: ReactNode) => (
  <NextIntlClientProvider locale="en" messages={messages}>
    {ui}
  </NextIntlClientProvider>
);

const offline = () => Promise.reject(new Error("Failed to fetch"));

let alert: ReturnType<typeof vi.spyOn>;
let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  alert = vi.spyOn(window, "alert").mockImplementation(() => {});
  vi.spyOn(window, "confirm").mockReturnValue(true);
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("SelectTournament", () => {
  const tournaments = Array.from({ length: 20 }, (_, i) => ({
    id: i + 1,
    name: `T${i + 1}`,
  }));

  async function renderList() {
    vi.mocked(getRecentTournaments).mockResolvedValueOnce({
      success: true,
      value: tournaments,
    } as never);
    render(withIntl(<SelectTournament />));
    await screen.findByText("T1");
  }

  it("re-enables Remove and reports the error when the delete rejects", async () => {
    vi.stubGlobal("fetch", vi.fn(offline));
    await renderList();

    const remove = screen.getByRole<HTMLButtonElement>("button", { name: "Remove T1" });
    fireEvent.click(remove);

    await waitFor(() => expect(alert).toHaveBeenCalledWith(messages.Select.unexpectederror));
    await waitFor(() => expect(remove.disabled).toBe(false));
    expect(screen.getByText("T1")).toBeTruthy();
    expect(consoleError).toHaveBeenCalled();
  });

  it("removes the tournament once the server deletes it", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ ok: true })));
    await renderList();

    fireEvent.click(screen.getByRole("button", { name: "Remove T1" }));

    await waitFor(() => expect(screen.queryByText("T1")).toBeNull());
    expect(alert).not.toHaveBeenCalled();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Remove T2" }).disabled).toBe(false);
  });

  it("removes nothing when the confirmation is cancelled", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(window.confirm).mockReturnValue(false);
    await renderList();

    fireEvent.click(screen.getByRole("button", { name: "Remove T1" }));

    expect(window.confirm).toHaveBeenCalledWith(`${messages.Select.remove} T1?`);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText("T1")).toBeTruthy();
  });

  it("keeps the tournament and reports the error when the server refuses", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ ok: false })));
    await renderList();

    const remove = screen.getByRole<HTMLButtonElement>("button", { name: "Remove T1" });
    fireEvent.click(remove);

    await waitFor(() => expect(alert).toHaveBeenCalledWith(messages.Select.unexpectederror));
    await waitFor(() => expect(remove.disabled).toBe(false));
    expect(screen.getByText("T1")).toBeTruthy();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("appends the next page when loading more", async () => {
    await renderList();
    vi.mocked(getRecentTournaments).mockResolvedValueOnce({
      success: true,
      value: [{ id: 21, name: "T21" }],
    } as never);

    fireEvent.click(screen.getByRole("button", { name: messages.Select.loadMore }));

    await screen.findByText("T21");
    expect(getRecentTournaments).toHaveBeenLastCalledWith(20);
    expect(screen.getByText("T1")).toBeTruthy();
    expect(alert).not.toHaveBeenCalled();
  });

  it("loads the next page only once when Load More is clicked twice", async () => {
    await renderList();
    let resolve!: (v: unknown) => void;
    vi.mocked(getRecentTournaments).mockReturnValueOnce(
      new Promise((r) => (resolve = r)) as never,
    );
    const loadMore = screen.getByRole<HTMLButtonElement>("button", { name: messages.Select.loadMore });

    fireEvent.click(loadMore);
    await waitFor(() => expect(loadMore.disabled).toBe(true));
    fireEvent.click(loadMore);
    resolve({ success: true, value: [{ id: 21, name: "T21" }] });

    await screen.findByText("T21");
    expect(screen.getAllByText("T21")).toHaveLength(1);
    // Once on mount, once for the page
    expect(getRecentTournaments).toHaveBeenCalledTimes(2);
  });

  it("reports the error when loading more fails", async () => {
    await renderList();
    vi.mocked(getRecentTournaments).mockResolvedValueOnce({
      success: false,
      error: "nope",
    } as never);

    fireEvent.click(screen.getByRole("button", { name: messages.Select.loadMore }));

    await waitFor(() => expect(alert).toHaveBeenCalledWith(messages.Select.unexpectederror));
    expect(screen.getByText("T20")).toBeTruthy();
  });

  it("reports the error when loading more rejects", async () => {
    await renderList();
    vi.mocked(getRecentTournaments).mockRejectedValueOnce(new Error("Failed to fetch"));
    const loadMore = screen.getByRole<HTMLButtonElement>("button", { name: messages.Select.loadMore });

    fireEvent.click(loadMore);

    await waitFor(() => expect(alert).toHaveBeenCalledWith(messages.Select.unexpectederror));
    await waitFor(() => expect(loadMore.disabled).toBe(false));
    expect(screen.getByText("T20")).toBeTruthy();
  });
});

describe("NewTournament", () => {
  it("re-enables Next and reports the error when creating rejects", async () => {
    vi.mocked(createTournament).mockRejectedValueOnce(new Error("Failed to fetch"));
    render(withIntl(<NewTournament />));

    fireEvent.click(screen.getByRole("button", { name: messages.Select.next }));

    await waitFor(() => expect(alert).toHaveBeenCalledWith(messages.Select.createfailed));
    const next = await screen.findByRole("button", { name: messages.Select.next });
    expect((next as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("Navbar", () => {
  it("logs out and goes home without an error message", async () => {
    vi.mocked(logout).mockResolvedValueOnce(undefined);
    render(withIntl(<Navbar />));

    fireEvent.click(screen.getByRole("button", { name: messages.Logout.logout }));

    expect(setUser).toHaveBeenCalledWith(null);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/"));
    expect(alert).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("reports the error and stays put when logging out rejects", async () => {
    vi.mocked(logout).mockRejectedValueOnce(new Error("Failed to fetch"));
    render(withIntl(<Navbar />));

    fireEvent.click(screen.getByRole("button", { name: messages.Logout.logout }));

    expect(setUser).toHaveBeenCalledWith(null);
    await waitFor(() => expect(alert).toHaveBeenCalledWith(messages.Logout.logoutfailed));
    expect(push).not.toHaveBeenCalled();
  });
});

describe("BulkPlayerEntry", () => {
  it("re-enables the button and reports the error when the request rejects", async () => {
    vi.stubGlobal("fetch", vi.fn(offline));
    render(withIntl(<BulkPlayerEntry tournamentId={1} onDone={vi.fn()} />));

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Ann\nBob" } });
    fireEvent.click(screen.getByRole("button", { name: messages.Select.addPlayersButton }));

    await waitFor(() => expect(alert).toHaveBeenCalledWith(messages.Select.unexpectederror));
    const add = await screen.findByRole("button", { name: messages.Select.addPlayersButton });
    expect((add as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("NewPlayer", () => {
  it("re-enables submit and reports the error when the request rejects", async () => {
    vi.stubGlobal("fetch", vi.fn(offline));
    const closeModal = vi.fn();
    render(withIntl(<NewPlayer closeModal={closeModal} />));

    const name = screen.getByPlaceholderText(messages.AddPlayer.name);
    fireEvent.change(name, { target: { value: "Ann" } });
    fireEvent.submit(name.closest("form")!);

    await waitFor(() => expect(alert).toHaveBeenCalledWith(messages.AddPlayer.erroraddingplayer));
    const submit = screen.getByRole<HTMLButtonElement>("button", { name: messages.AddPlayer.submit });
    await waitFor(() => expect(submit.disabled).toBe(false));
    expect(closeModal).not.toHaveBeenCalled();
    expect(tournamentContext.setPlayers).not.toHaveBeenCalled();
  });
});

describe("TournamentTitle — edit tournament", () => {
  async function save() {
    render(withIntl(<TournamentTitle />));
    fireEvent.click(screen.getByRole("button", { name: messages.AddPlayer.edittournament }));
    fireEvent.click(await screen.findByRole("button", { name: messages.AddPlayer.submit }));
  }

  it("reports the error when the request rejects", async () => {
    vi.stubGlobal("fetch", vi.fn(offline));
    await save();

    await waitFor(() => expect(alert).toHaveBeenCalledWith(messages.Select.unexpectederror));
    expect(tournamentContext.setTournament).not.toHaveBeenCalled();
  });

  it("reports the error when the server refuses", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ ok: false })));
    await save();

    await waitFor(() => expect(alert).toHaveBeenCalledWith(messages.Select.unexpectederror));
    expect(tournamentContext.setTournament).not.toHaveBeenCalled();
  });

  it("updates the tournament when the server saves it", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ ok: true })));
    await save();

    await waitFor(() =>
      expect(tournamentContext.setTournament).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Spring Open" }),
      ),
    );
    expect(alert).not.toHaveBeenCalled();
  });
});
