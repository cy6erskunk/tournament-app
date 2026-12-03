import { describe, it, expect, vi, beforeEach } from "vitest";
import { getSession, logout, removeAuthCookie, userLogin } from "./auth";
import * as sessionHelper from "@/helpers/getsession";
import * as loginDb from "@/database/userLogin";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

vi.mock("@/helpers/getsession", () => ({ getSession: vi.fn() }));
vi.mock("@/database/userLogin", () => ({ userLogin: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const cookieStore = { delete: vi.fn() };

describe("auth actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(cookies).mockResolvedValue(cookieStore as any);
  });

  it("passes credentials through to userLogin", async () => {
    vi.mocked(loginDb.userLogin).mockResolvedValue({
      success: true,
      value: { name: "alice", role: "user" },
    });

    await userLogin("alice", "secret");

    expect(loginDb.userLogin).toHaveBeenCalledWith("alice", "secret");
  });

  it("rejects non-string credentials", async () => {
    for (const [u, p] of [
      [{ $ne: "" }, "secret"],
      ["alice", ["secret"]],
      [null, null],
    ]) {
      expect(await userLogin(u as string, p as string)).toEqual({
        success: false,
        error: "Invalid input",
      });
    }
    expect(loginDb.userLogin).not.toHaveBeenCalled();
  });

  it("returns the caller's own session", async () => {
    const session = {
      success: true as const,
      value: { name: "alice", role: "user" as const },
    };
    vi.mocked(sessionHelper.getSession).mockResolvedValue(session);

    expect(await getSession()).toEqual(session);
  });

  it("removeAuthCookie only clears the auth cookie", async () => {
    await removeAuthCookie();

    expect(cookieStore.delete).toHaveBeenCalledOnce();
    expect(cookieStore.delete).toHaveBeenCalledWith("token");
  });

  it("removeAuthCookie ignores a cookie name sent by the client", async () => {
    await (removeAuthCookie as (name: string) => Promise<void>)("NEXT_LOCALE");

    expect(cookieStore.delete).toHaveBeenCalledOnce();
    expect(cookieStore.delete).toHaveBeenCalledWith("token");
  });

  it("logout clears the auth cookie and redirects home", async () => {
    await logout();

    expect(cookieStore.delete).toHaveBeenCalledWith("token");
    expect(redirect).toHaveBeenCalledWith("/");
  });
});
