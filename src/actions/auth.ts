"use server";

// Server Actions are public HTTP endpoints: every export here must check
// access itself before touching the database layer.

import { cookies } from "next/headers";
import { z } from "zod";
import * as login from "@/database/userLogin";
import * as session from "@/helpers/getsession";
import { INVALID_INPUT } from "@/helpers/actionErrors";

const credentials = z.tuple([z.string(), z.string()]);

// Public by design: this is how users get a session
export async function userLogin(username: string, password: string) {
  const input = credentials.safeParse([username, password]);
  if (!input.success) {
    return { success: false as const, error: INVALID_INPUT };
  }
  return login.userLogin(...input.data);
}

// Returns only the caller's own decoded session
export async function getSession() {
  return session.getSession();
}

// The client navigates afterwards: a redirect() here would reject the
// action's promise on the client even though logout succeeded
export async function logout() {
  (await cookies()).delete("token");
}

// Only ever clears the auth cookie, never an arbitrary name
export async function removeAuthCookie() {
  (await cookies()).delete("token");
}
