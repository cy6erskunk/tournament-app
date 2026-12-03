import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "@/languages/en.json";
import Login from "./login";
import { getSession, removeAuthCookie, userLogin } from "@/actions/auth";

vi.mock("@/actions/auth", () => ({
  getSession: vi.fn(),
  removeAuthCookie: vi.fn(),
  userLogin: vi.fn(),
}));

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

const setUser = vi.fn();
vi.mock("@/context/UserContext", () => ({
  useUserContext: () => ({ user: null, setUser }),
}));

const renderLogin = () =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Login />
    </NextIntlClientProvider>,
  );

describe("Login", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(removeAuthCookie).mockResolvedValue(undefined);
  });

  // getSession() fails for expired tokens ("TokenExpiredError") and for tokens
  // it can't verify, e.g. signed with a rotated JWT_SECRET
  it.each(["TokenExpiredError", "Error getting session", "Error with role"])(
    "clears a stale cookie (%s) and stays on the login form",
    async (error) => {
      vi.mocked(getSession).mockResolvedValue({ success: false, error });

      renderLogin();

      await waitFor(() => expect(removeAuthCookie).toHaveBeenCalledOnce());
      expect(push).not.toHaveBeenCalled();
      expect(screen.getByLabelText(messages.Login.name)).toBeTruthy();
    },
  );

  it("redirects to tournament selection with a valid session", async () => {
    vi.mocked(getSession).mockResolvedValue({
      success: true,
      value: { name: "alice", role: "admin" },
    });

    renderLogin();

    await waitFor(() => expect(push).toHaveBeenCalledWith("/select"));
    expect(removeAuthCookie).not.toHaveBeenCalled();
  });

  it("lets the user log in again after a stale cookie was cleared", async () => {
    vi.mocked(getSession).mockResolvedValue({
      success: false,
      error: "TokenExpiredError",
    });
    const user = { name: "alice", role: "admin" as const };
    vi.mocked(userLogin).mockResolvedValue({ success: true, value: user });

    renderLogin();
    await waitFor(() => expect(removeAuthCookie).toHaveBeenCalledOnce());

    fireEvent.change(screen.getByLabelText(messages.Login.name), {
      target: { value: " alice " },
    });
    fireEvent.change(screen.getByLabelText(messages.Login.password), {
      target: { value: "secret" },
    });
    fireEvent.submit(screen.getByLabelText(messages.Login.name).closest("form")!);

    await waitFor(() => expect(push).toHaveBeenCalledWith("/select"));
    expect(userLogin).toHaveBeenCalledWith("alice", "secret");
    expect(setUser).toHaveBeenCalledWith(user);
  });
});
