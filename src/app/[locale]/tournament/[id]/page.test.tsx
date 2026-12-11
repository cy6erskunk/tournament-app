import { describe, it, expect, vi, beforeEach } from "vitest";
import Page from "./page";
import { getTournamentWithId } from "@/database/getTournament";
import { getSession } from "@/helpers/getsession";
import { notFound, redirect } from "next/navigation";
import { TOURNAMENT_NOT_FOUND } from "@/helpers/actionErrors";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

vi.mock("@/database/getTournament", () => ({
  getTournamentWithId: vi.fn(),
}));

vi.mock("@/helpers/getsession", () => ({
  getSession: vi.fn(),
}));

vi.mock("@/components/navbar", () => ({ default: () => null }));
vi.mock("@/components/Tournaments/TournamentButtons", () => ({
  default: () => null,
}));
vi.mock("@/components/Tournaments/TournamentInfo", () => ({
  default: () => null,
}));
vi.mock("@/components/tournamentNavbarContent", () => ({
  default: () => null,
}));
vi.mock("@/context/TournamentContext", () => ({
  TournamentContextProvider: () => null,
}));

const props = { params: Promise.resolve({ id: "7" }) };

describe("tournament page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue({
      success: true,
      value: { role: "admin" },
    } as any);
  });

  it("renders when the tournament exists", async () => {
    vi.mocked(getTournamentWithId).mockResolvedValue({
      success: true,
      value: { id: 7, public_results: false } as any,
    });

    await expect(Page(props)).resolves.toBeTruthy();
    expect(notFound).not.toHaveBeenCalled();
  });

  it("calls notFound when the tournament doesn't exist", async () => {
    vi.mocked(getTournamentWithId).mockResolvedValue({
      success: false,
      error: TOURNAMENT_NOT_FOUND,
    });

    await expect(Page(props)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
  });

  it("throws, not notFound, when the lookup fails", async () => {
    vi.mocked(getTournamentWithId).mockResolvedValue({
      success: false,
      error: "Error fetching tournaments",
    });

    await expect(Page(props)).rejects.toThrow("Error fetching tournaments");
    expect(notFound).not.toHaveBeenCalled();
  });

  it("redirects signed-out visitors when the tournament doesn't exist", async () => {
    vi.mocked(getSession).mockResolvedValue({ success: false } as any);
    vi.mocked(getTournamentWithId).mockResolvedValue({
      success: false,
      error: TOURNAMENT_NOT_FOUND,
    });

    await expect(Page(props)).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/");
    expect(notFound).not.toHaveBeenCalled();
  });

  it("redirects signed-out visitors when the lookup fails", async () => {
    vi.mocked(getSession).mockResolvedValue({ success: false } as any);
    vi.mocked(getTournamentWithId).mockResolvedValue({
      success: false,
      error: "Error fetching tournaments",
    });

    await expect(Page(props)).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/");
    expect(notFound).not.toHaveBeenCalled();
  });
});
