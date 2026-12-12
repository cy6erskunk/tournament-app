import { describe, it, expect, vi, beforeEach } from "vitest";
import { INVALID_ID_PARAMS } from "@/helpers/__tests__/invalidIds";
import Page from "./page";
import { getTournamentWithId } from "@/database/getTournament";
import { getSession } from "@/helpers/getsession";
import { notFound, redirect } from "next/navigation";
import { TOURNAMENT_NOT_FOUND } from "@/helpers/actionErrors";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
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

const props = (id: string) => ({ params: Promise.resolve({ id }) });

describe("tournament page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue({
      success: true,
      value: { name: "admin", role: "admin" },
    });
    vi.mocked(getTournamentWithId).mockResolvedValue({
      success: true,
      value: { id: 7, name: "Cup", public_results: true } as any,
    });
  });

  it("looks up a valid tournament id", async () => {
    await Page(props("7"));

    expect(getTournamentWithId).toHaveBeenCalledWith(7);
    expect(notFound).not.toHaveBeenCalled();
  });

  it("renders a tournament without public results for a signed-in user", async () => {
    vi.mocked(getTournamentWithId).mockResolvedValue({
      success: true,
      value: { id: 7, name: "Cup", public_results: false } as any,
    });

    await expect(Page(props("7"))).resolves.toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
    expect(notFound).not.toHaveBeenCalled();
  });

  it("calls notFound when the tournament doesn't exist", async () => {
    vi.mocked(getTournamentWithId).mockResolvedValue({
      success: false,
      error: TOURNAMENT_NOT_FOUND,
    });

    await expect(Page(props("7"))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
  });

  it("throws, not notFound, when the lookup fails", async () => {
    vi.mocked(getTournamentWithId).mockResolvedValue({
      success: false,
      error: "Error fetching tournaments",
    });

    await expect(Page(props("7"))).rejects.toThrow("Error fetching tournaments");
    expect(notFound).not.toHaveBeenCalled();
  });

  it.each(INVALID_ID_PARAMS)(
    "calls notFound() for invalid tournament id %j without a lookup",
    async (id) => {
      await expect(Page(props(id))).rejects.toThrow("NEXT_NOT_FOUND");

      expect(notFound).toHaveBeenCalled();
      expect(getTournamentWithId).not.toHaveBeenCalled();
    },
  );

  describe("signed out", () => {
    beforeEach(() => {
      vi.mocked(getSession).mockResolvedValue({ success: false } as any);
    });

    it("renders a tournament with public results", async () => {
      await Page(props("7"));

      expect(redirect).not.toHaveBeenCalled();
      expect(notFound).not.toHaveBeenCalled();
    });

    it("redirects away from a tournament without public results", async () => {
      vi.mocked(getTournamentWithId).mockResolvedValue({
        success: true,
        value: { id: 7, name: "Cup", public_results: false } as any,
      });

      await expect(Page(props("7"))).rejects.toThrow("NEXT_REDIRECT");
      expect(redirect).toHaveBeenCalledWith("/");
    });

    it("redirects, not notFound, when the tournament doesn't exist", async () => {
      vi.mocked(getTournamentWithId).mockResolvedValue({
        success: false,
        error: TOURNAMENT_NOT_FOUND,
      });

      await expect(Page(props("7"))).rejects.toThrow("NEXT_REDIRECT");
      expect(redirect).toHaveBeenCalledWith("/");
      expect(notFound).not.toHaveBeenCalled();
    });

    it("redirects, not throws, when the lookup fails", async () => {
      vi.mocked(getTournamentWithId).mockResolvedValue({
        success: false,
        error: "Error fetching tournaments",
      });

      await expect(Page(props("7"))).rejects.toThrow("NEXT_REDIRECT");
      expect(redirect).toHaveBeenCalledWith("/");
      expect(notFound).not.toHaveBeenCalled();
    });

    it("calls notFound() for a malformed id, without a lookup", async () => {
      await expect(Page(props("1e3"))).rejects.toThrow("NEXT_NOT_FOUND");
      expect(getTournamentWithId).not.toHaveBeenCalled();
      expect(redirect).not.toHaveBeenCalled();
    });
  });
});
