import { describe, it, expect, vi, beforeEach } from "vitest";
import Page from "./page";
import { getTournamentWithId } from "@/database/getTournament";
import { getSession } from "@/helpers/getsession";
import { notFound } from "next/navigation";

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

  it.each(["", "0", "1.5", "-1", "0x10", "1e3", " 7", "2147483648"])(
    "calls notFound() for invalid tournament id %j without a lookup",
    async (id) => {
      await expect(Page(props(id))).rejects.toThrow("NEXT_NOT_FOUND");

      expect(notFound).toHaveBeenCalled();
      expect(getTournamentWithId).not.toHaveBeenCalled();
    },
  );
});
