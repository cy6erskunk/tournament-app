import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import DeviceManagement from "./DeviceManagement";
import QRAuditLog from "./QRAuditLog";
import type { QRAuditLog as QRAuditLogType } from "@/database/getQRAuditLogs";

// `t` must be the same function on every render: QRAuditLog's fetchLogs is a
// useCallback on [t] and its effect depends on fetchLogs, so a new `t` per
// render would refetch in a loop (real next-intl returns a stable `t`).
const t = (key: string) => key;
vi.mock("next-intl", () => ({ useTranslations: () => t }));

// Stand-in for the delete modal: confirming calls onSuccess like the real one.
const CONFIRM_DELETE = "confirm-delete";
vi.mock("./DeleteDeviceModal", () => ({
  default: ({ onSuccess }: { onSuccess: () => void }) => (
    <button type="button" onClick={onSuccess}>
      {CONFIRM_DELETE}
    </button>
  ),
}));

const ok = (data: unknown) =>
  Promise.resolve({ ok: true, json: () => Promise.resolve(data) } as Response);
const notOk = () =>
  Promise.resolve({ ok: false, json: () => Promise.resolve({}) } as Response);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const device = (token: string, name: string) => ({
  device_token: token,
  submitter_name: name,
  created_at: "2026-01-01T00:00:00Z",
  last_used: null,
});

describe("DeviceManagement data loading", () => {
  beforeEach(() => {
    global.fetch = vi.fn();
  });

  it("shows loading, then the fetched devices", async () => {
    const response = deferred<Response>();
    vi.mocked(fetch).mockReturnValueOnce(response.promise);

    render(<DeviceManagement />);

    expect(screen.getByText("loading")).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith("/api/admin/devices");

    response.resolve(await ok([device("tok-1", "Scorer A")]));

    expect(await screen.findByText("Scorer A")).toBeTruthy();
    expect(screen.queryByText("loading")).toBeNull();
  });

  it("shows the error and clears loading when the response is not ok", async () => {
    vi.mocked(fetch).mockReturnValueOnce(notOk());

    render(<DeviceManagement />);

    expect(
      await screen.findByText("Failed to fetch devices"),
    ).toBeTruthy();
    expect(screen.queryByText("loading")).toBeNull();
  });

  it("shows the error message when the request fails", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error("Network down"));

    render(<DeviceManagement />);

    expect(await screen.findByText("Network down")).toBeTruthy();
  });

  it("shows loading again while refetching after a delete, then the new list", async () => {
    const refetch = deferred<Response>();
    vi.mocked(fetch)
      .mockReturnValueOnce(
        ok([device("tok-1", "Scorer A"), device("tok-2", "Scorer B")]),
      )
      .mockReturnValueOnce(refetch.promise);

    render(<DeviceManagement />);

    fireEvent.click((await screen.findAllByText("delete"))[0]);
    fireEvent.click(screen.getByText(CONFIRM_DELETE));

    expect(screen.getByText("loading")).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(2);

    refetch.resolve(await ok([device("tok-2", "Scorer B")]));

    expect(await screen.findByText("Scorer B")).toBeTruthy();
    expect(screen.queryByText("Scorer A")).toBeNull();
    expect(screen.queryByText("loading")).toBeNull();
  });
});

const log = (
  id: number,
  tournament: [number, string],
  player1: string,
  submitter: string | null,
): QRAuditLogType => ({
  id,
  tournament_id: tournament[0],
  tournament_name: tournament[1],
  match_number: id,
  round_order: 1,
  round_type: "pools",
  player1,
  player2: "Opponent",
  player1_hits: 5,
  player2_hits: 3,
  winner: player1,
  submitted_by_token: null,
  submitter_name: submitter,
  submitted_at: null,
});

describe("QRAuditLog data loading and filtering", () => {
  const spring: [number, string] = [1, "Spring Cup"];
  const autumn: [number, string] = [2, "Autumn Cup"];
  const logs = [
    log(1, spring, "Aino", "Device A"),
    log(2, spring, "Bertil", "Device B"),
    log(3, autumn, "Cecilia", "Device A"),
  ];

  const visiblePlayers = () =>
    ["Aino", "Bertil", "Cecilia"].filter(
      (name) => screen.queryByText(`${name} vs Opponent`) !== null,
    );

  beforeEach(() => {
    global.fetch = vi.fn();
  });

  it("shows loading, then all logs, fetching once", async () => {
    vi.mocked(fetch).mockReturnValueOnce(ok(logs));

    render(<QRAuditLog />);

    expect(screen.getByText("loading")).toBeTruthy();
    await screen.findByText("Aino vs Opponent");
    expect(visiblePlayers()).toEqual(["Aino", "Bertil", "Cecilia"]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith("/api/admin/qr-audit");
  });

  it("filters by tournament, by submitter, and by both", async () => {
    vi.mocked(fetch).mockReturnValueOnce(ok(logs));

    render(<QRAuditLog />);
    await screen.findByText("Aino vs Opponent");

    const tournament = screen.getByLabelText("filterByTournament");
    const submitter = screen.getByLabelText("filterBySubmitter");

    fireEvent.change(tournament, { target: { value: "1" } });
    expect(visiblePlayers()).toEqual(["Aino", "Bertil"]);

    fireEvent.change(submitter, { target: { value: "Device A" } });
    expect(visiblePlayers()).toEqual(["Aino"]);

    fireEvent.change(tournament, { target: { value: "all" } });
    expect(visiblePlayers()).toEqual(["Aino", "Cecilia"]);

    fireEvent.change(submitter, { target: { value: "all" } });
    expect(visiblePlayers()).toEqual(["Aino", "Bertil", "Cecilia"]);
  });

  it("shows the error when the response is not ok", async () => {
    vi.mocked(fetch).mockReturnValueOnce(notOk());

    render(<QRAuditLog />);

    expect(await screen.findByText("errorFetchingLogs")).toBeTruthy();
    await waitFor(() =>
      expect(screen.queryByText("loading")).toBeNull(),
    );
  });
});
