import { describe, it, expect, vi, beforeEach } from "vitest";
import { INVALID_ID_PARAMS } from "@/helpers/__tests__/invalidIds";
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

  it("returns 403 for an anonymous request", async () => {
    vi.mocked(getSession).mockResolvedValue({ success: false } as any);

    const response = await GET(request(), makeParams("7"));

    expect(response.status).toBe(403);
    expect(getTournamentPlayers).not.toHaveBeenCalled();
  });

  it("returns 403 for a non-admin user", async () => {
    vi.mocked(getSession).mockResolvedValue({
      success: true,
      value: { name: "user", role: "user" },
    });

    const response = await GET(request(), makeParams("7"));

    expect(response.status).toBe(403);
    expect(getTournamentPlayers).not.toHaveBeenCalled();
  });

  it.each(INVALID_ID_PARAMS)(
    "returns 400 for invalid tournament id %j",
    async (id) => {
      const response = await GET(request(), makeParams(id));

      expect(response.status).toBe(400);
      expect(await response.text()).toBe("Invalid tournament ID");
      expect(getTournamentPlayers).not.toHaveBeenCalled();
    },
  );
});
