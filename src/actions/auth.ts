"use server";

// Server Actions are public HTTP endpoints: every export here must check
// access itself before touching the database layer.

import * as login from "@/database/userLogin";

// Public by design: this is how users get a session
export async function userLogin(username: string, password: string) {
  return login.userLogin(username, password);
}
