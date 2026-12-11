import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "./route";
import { getTournamentWithId } from "@/database/getTournament";
import { newPlayer, addPlayer } from "@/database/newPlayer";
import { getSession } from "@/helpers/getsession";

vi.mock("@/database/getTournament", () => ({
  getTournamentWithId: vi.fn(),
}));

vi.mock("@/database/newPlayer", () => ({
  newPlayer: vi.fn(),
  addPlayer: vi.fn(),
}));

vi.mock("@/helpers/getsession", () => ({
  getSession: vi.fn(),
}));

const request = () =>
  new Request("http://localhost/api/tournament/7/players/bulk", {
    method: "POST",
    body: JSON.stringify({ names: ["Alice"] }),
  });
const makeParams = (tournamentId: string) => ({
  params: Promise.resolve({ tournamentId }),
});

describe("POST /api/tournament/[tournamentId]/players/bulk", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSession).mockResolvedValue({
      success: true,
      value: { name: "admin", role: "admin" },
    });
  });

  it("adds players to a valid tournament id", async () => {
    vi.mocked(getTournamentWithId).mockResolvedValue({
      success: true,
      value: { id: 7 } as any,
    });
    vi.mocked(newPlayer).mockResolvedValue({ success: true } as any);
    vi.mocked(addPlayer).mockResolvedValue({ success: true } as any);

    const response = await POST(request(), makeParams("7"));

    expect(response.status).toBe(200);
    expect(getTournamentWithId).toHaveBeenCalledWith(7);
    expect(addPlayer).toHaveBeenCalledWith("Alice", 7);
  });

  it.each(["", "0", "1.5", "-1", "0x10", "1e3", " 7", "2147483648"])(
    "returns 400 for invalid tournament id %j",
    async (id) => {
      const response = await POST(request(), makeParams(id));

      expect(response.status).toBe(400);
      expect(getTournamentWithId).not.toHaveBeenCalled();
      expect(newPlayer).not.toHaveBeenCalled();
      expect(addPlayer).not.toHaveBeenCalled();
    },
  );
});
