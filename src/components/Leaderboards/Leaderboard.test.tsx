import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "@/languages/en.json";
import Leaderboard from "./Leaderboard";
import { ann, baseContext, ben, cid, dee, eve, pool1, pool2, withdrawalScenario } from "./__tests__/fixtures";

const mockUseTournamentContext = vi.fn();
vi.mock("@/context/TournamentContext", () => ({
  useTournamentContext: () => mockUseTournamentContext(),
}));

function renderLeaderboard() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Leaderboard />
    </NextIntlClientProvider>,
  );
}

/** Player names in the table's body rows, top to bottom. */
function namesIn(table: HTMLElement) {
  return within(table)
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[1].textContent);
}

/** The table that follows a pool heading. */
function tableUnder(heading: string) {
  const section = screen.getByRole("heading", { name: heading }).parentElement!;
  return within(section).getByRole("table");
}

describe("Leaderboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders nothing while loading", () => {
    mockUseTournamentContext.mockReturnValue(baseContext({ loading: true }));

    const { container } = renderLeaderboard();

    expect(container.innerHTML).toBe("");
  });

  it("shows one table with all players and no pool heading for a single pool", () => {
    mockUseTournamentContext.mockReturnValue(baseContext());

    renderLeaderboard();

    expect(screen.getByText("Spring Cup")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Pool 1" })).toBeNull();
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(namesIn(screen.getByRole("table"))).toEqual(["Ann", "Dee", "Cid", "Ben"]);
  });

  it("ranks each pool in its own table when there are several pools", () => {
    mockUseTournamentContext.mockReturnValue(
      baseContext({ pools: [pool1, pool2] }),
    );

    renderLeaderboard();

    expect(screen.getAllByRole("table")).toHaveLength(2);
    expect(namesIn(tableUnder("Pool 1"))).toEqual(["Ann", "Ben"]);
    expect(namesIn(tableUnder("Pool 2"))).toEqual(["Dee", "Cid"]);
    expect(screen.queryByRole("heading", { name: "Unassigned" })).toBeNull();
  });

  it("adds an Unassigned table for players without a pool", () => {
    mockUseTournamentContext.mockReturnValue(
      baseContext({ pools: [pool1, pool2], players: [ann, ben, cid, dee, eve, null] }),
    );

    renderLeaderboard();

    expect(screen.getAllByRole("table")).toHaveLength(3);
    expect(namesIn(tableUnder("Unassigned"))).toEqual(["Eve"]);
    expect(namesIn(tableUnder("Pool 1"))).toEqual(["Ann", "Ben"]);
  });

  it("annuls a withdrawn fencer's bouts before seeding and lists them last", () => {
    mockUseTournamentContext.mockReturnValue(baseContext({ players: withdrawalScenario() }));

    renderLeaderboard();

    expect(namesIn(screen.getByRole("table"))).toEqual(["Lou", "Kim", "Wes(Withdrawn)"]);
    const wesRow = screen.getAllByRole("row").find((r) => r.textContent?.includes("Wes"))!;
    const cells = within(wesRow).getAllByRole("cell");
    expect(cells[0].textContent).toBe("–");
    expect(cells[3].textContent).toBe("0W 0L");
  });

  it("keeps annulling the bouts of a fencer who withdrew before seeding", () => {
    mockUseTournamentContext.mockReturnValue(
      baseContext({ players: withdrawalScenario("beforeSeeding") }),
    );

    renderLeaderboard();

    expect(namesIn(screen.getByRole("table"))).toEqual(["Lou", "Kim", "Wes(Withdrawn)"]);
  });

  it("keeps the pools results as fenced for a fencer who withdrew after seeding", () => {
    mockUseTournamentContext.mockReturnValue(
      baseContext({ players: withdrawalScenario("afterSeeding") }),
    );

    renderLeaderboard();

    expect(namesIn(screen.getByRole("table"))).toEqual(["Kim", "Lou", "Wes(Withdrawn)"]);
  });
});
