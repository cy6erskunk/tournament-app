"use server";

import { cookies } from "next/headers";

// Server Action: only ever clears the auth cookie, never an arbitrary name
export async function removeAuthCookie() {
  (await cookies()).delete("token");
}
