import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET } from "./route";
import { getTournamentPlayers } from "@/database/getTournamentPlayers";
import { getSession } from "@/helpers/getsession";

vi.mock("@/database/getTournamentPlayers", () => ({
  getTournamentPlayers: vi.fn(),
}));

vi.mock("@/helpers/getsession", () => ({
  getSession: vi.fn(),
}));

const request = () =>
  new Request("http://localhost/api/tournament/7/players");
const makeParams = (tournamentId: string) => ({
  params: Promise.resolve({ tournamentId }),
});

describe("GET /api/tournament/[tournamentId]/players", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue({
      success: true,
      value: { name: "admin", role: "admin" },
    });
    vi.mocked(getTournamentPlayers).mockResolvedValue({
      success: true,
      value: [],
    });
  });

  it("returns the players of a tournament", async () => {
    const response = await GET(request(), makeParams("7"));

    expect(response.status).toBe(200);
    expect(getTournamentPlayers).toHaveBeenCalledWith(7);
  });

  it.each(["", "0", "1.5", "-1", "0x10", "1e3", " 7", "2147483648"])(
    "returns 400 for invalid tournament id %j",
    async (id) => {
      const response = await GET(request(), makeParams(id));

      expect(response.status).toBe(400);
      expect(getTournamentPlayers).not.toHaveBeenCalled();
    },
  );
});
