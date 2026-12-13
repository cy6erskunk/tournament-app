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

// Stable instance, like Next's useRouter: a new object per render would
// re-run login.tsx's session effect (which depends on router) on re-render
const push = vi.fn();
const router = { push };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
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

  // Every getSession() failure must leave the user on the login form: no
  // cookie at all, an expired token, one it can't verify (e.g. signed with a
  // rotated JWT_SECRET), or one with an unknown role
  it.each([
    "No cookie found",
    'No cookie with name "token" found',
    "TokenExpiredError",
    "Error getting session",
    "Error with role",
  ])("clears the cookie (%s) and stays on the login form", async (error) => {
    vi.mocked(getSession).mockResolvedValue({ success: false, error });

    renderLogin();

    await waitFor(() => expect(removeAuthCookie).toHaveBeenCalledOnce());
    expect(push).not.toHaveBeenCalled();
    const signIn = screen.getByRole("button", { name: messages.Login.submit });
    expect((signIn as HTMLButtonElement).disabled).toBe(false);
  });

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
    // Click the real button, so a stuck disabled state would block the login
    fireEvent.click(screen.getByRole("button", { name: messages.Login.submit }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/select"));
    expect(userLogin).toHaveBeenCalledWith("alice", "secret");
    expect(setUser).toHaveBeenCalledWith(user);
    // The fresh session cookie must survive: no second clear after logging in
    expect(removeAuthCookie).toHaveBeenCalledOnce();
  });

  it("reports the failure and re-enables the form when the login call rejects", async () => {
    vi.mocked(getSession).mockResolvedValue({ success: false, error: "No cookie found" });
    // Network failure, or a stale action id after a deploy
    vi.mocked(userLogin).mockRejectedValue(new Error("Failed to fetch"));
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    renderLogin();
    await waitFor(() => expect(removeAuthCookie).toHaveBeenCalledOnce());
    fireEvent.change(screen.getByLabelText(messages.Login.name), { target: { value: "alice" } });
    fireEvent.change(screen.getByLabelText(messages.Login.password), { target: { value: "secret" } });
    const signIn = screen.getByRole("button", { name: messages.Login.submit }) as HTMLButtonElement;
    fireEvent.click(signIn);

    await waitFor(() => expect(alert).toHaveBeenCalledWith(messages.Login.loginfailed));
    await waitFor(() => expect(signIn.disabled).toBe(false));
    expect(push).not.toHaveBeenCalled();
    expect(setUser).not.toHaveBeenCalled();
    alert.mockRestore();
    consoleError.mockRestore();
  });
});
