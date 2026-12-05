import { Kysely } from "kysely";

// A fencer who withdraws from a tournament: their pools bouts are annulled
// before seeding, they are not seeded, and in the bracket their opponent
// advances by walkover.
export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable("tournament_players")
    .addColumn("withdrawn", "boolean", (col) => col.notNull().defaultTo(false))
    .execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.alterTable("tournament_players").dropColumn("withdrawn").execute();
}
