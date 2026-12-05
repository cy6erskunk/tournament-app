import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "@/languages/en.json";
import LeaderboardSidebar from "./LeaderboardSidebar";
import { ann, baseContext, ben, bout, cid, dee, eve, player, pool1, pool2, withdrawalScenario } from "./__tests__/fixtures";

const mockUseTournamentContext = vi.fn();
vi.mock("@/context/TournamentContext", () => ({
  useTournamentContext: () => mockUseTournamentContext(),
}));

function renderSidebar() {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <LeaderboardSidebar />
    </NextIntlClientProvider>,
  );
  return within(screen.getByRole("table"))
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.textContent);
}

describe("LeaderboardSidebar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("ranks all players together when there is a single pool", () => {
    mockUseTournamentContext.mockReturnValue(baseContext());

    expect(renderSidebar()).toEqual(["1.Ann", "2.Dee", "3.Cid", "4.Ben"]);
  });

  it("ranks each pool separately, restarting at 1, when there are several pools", () => {
    mockUseTournamentContext.mockReturnValue(baseContext({ pools: [pool1, pool2] }));

    expect(renderSidebar()).toEqual(["Pool 1", "1.Ann", "2.Ben", "Pool 2", "1.Dee", "2.Cid"]);
  });

  it("lists players without a pool in an Unassigned section", () => {
    mockUseTournamentContext.mockReturnValue(
      baseContext({ pools: [pool1, pool2], players: [ann, ben, cid, dee, eve, null] }),
    );

    expect(renderSidebar()).toEqual([
      "Pool 1", "1.Ann", "2.Ben",
      "Pool 2", "1.Dee", "2.Cid",
      "Unassigned", "1.Eve",
    ]);
  });

  it("ranks pools by the active round's bouts only", () => {
    const rounds = [
      { id: 10, tournament_id: 1, round_order: 1, type: "pools" },
      { id: 11, tournament_id: 1, round_order: 2, type: "pools" },
    ];
    // Round 10: Fay beats Gus twice; round 11: Gus wins both
    const fay = player("Fay", 1, [bout("Fay", true, 10), bout("Fay", true, 10), bout("Fay", false, 11), bout("Fay", false, 11)]);
    const gus = player("Gus", 1, [bout("Gus", false, 10), bout("Gus", false, 10), bout("Gus", true, 11), bout("Gus", true, 11)]);
    const hal = player("Hal", 2, [bout("Hal", true, 11), bout("Hal", true, 11)]);

    mockUseTournamentContext.mockReturnValue(
      baseContext({ pools: [pool1, pool2], players: [fay, gus, hal], rounds, activeRound: 2 }),
    );

    expect(renderSidebar()).toEqual(["Pool 1", "1.Gus", "2.Fay", "Pool 2", "1.Hal"]);
  });

  it("annuls a withdrawn fencer's bouts before seeding and lists them last without a rank", () => {
    mockUseTournamentContext.mockReturnValue(baseContext({ players: withdrawalScenario() }));

    expect(renderSidebar()).toEqual(["1.Lou", "2.Kim", "–Wes(Withdrawn)"]);
  });

  it("does the same within a pool section", () => {
    mockUseTournamentContext.mockReturnValue(
      baseContext({ pools: [pool1, pool2], players: [...withdrawalScenario(), dee] }),
    );

    expect(renderSidebar()).toEqual(["Pool 1", "1.Lou", "2.Kim", "–Wes(Withdrawn)", "Pool 2", "1.Dee"]);
  });

  it("keeps annulling the bouts of a fencer who withdrew before seeding", () => {
    mockUseTournamentContext.mockReturnValue(
      baseContext({ players: withdrawalScenario("beforeSeeding") }),
    );

    expect(renderSidebar()).toEqual(["1.Lou", "2.Kim", "–Wes(Withdrawn)"]);
  });

  it("keeps the pools results as fenced for a fencer who withdrew after seeding", () => {
    mockUseTournamentContext.mockReturnValue(
      baseContext({ players: withdrawalScenario("afterSeeding") }),
    );

    expect(renderSidebar()).toEqual(["1.Kim", "2.Lou", "–Wes(Withdrawn)"]);
  });
});
