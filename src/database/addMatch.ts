import "server-only";
import { Result } from "@/types/result";
import { db } from "./database";
import { NewMatch, MatchRow } from "@/types/MatchTypes";

// Type guard to check if the error has a code property
function isErrorWithCode(error: any): error is { code: string } {
  return typeof error === "object" && "code" in error;
}

// add match
export async function addMatch(
  form: NewMatch
): Promise<Result<MatchRow, { value: string; code?: number }>> {
  try {
    const res = await db
      .insertInto("matches")
      .values(form)
      .returningAll()
      .executeTakeFirst();

    if (!res) {
      return { success: false, error: { value: "The match could not be saved" } };
    }

    return { success: true, value: res };
  } catch (error) {
    console.log(error);
    // Check if the error is due to a unique key constraint violation
    if (isErrorWithCode(error) && error.code === "23505") {
      return {
        success: false,
        error: {
          value: "These fencers already have a match in this round",
          code: Number(error.code),
        },
      };
    }

    return { success: false, error: { value: "The match could not be saved" } };
  }
}
