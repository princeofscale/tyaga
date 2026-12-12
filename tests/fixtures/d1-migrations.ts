import { readFile, readdir } from "node:fs/promises";
import type { Miniflare } from "miniflare";

type TestDatabase = Awaited<ReturnType<Miniflare["getD1Database"]>>;

/** Use a fresh Worker database per test, but avoid a D1 round trip for each statement. */
export async function applyD1Migrations(
  db: TestDatabase,
  afterFirstMigration?: (db: TestDatabase) => Promise<void>,
): Promise<void> {
  const files = (await readdir("drizzle")).filter((file) => file.endsWith(".sql")).sort();
  for (const [index, file] of files.entries()) {
    const statements = (await readFile(`drizzle/${file}`, "utf8"))
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter(Boolean);
    if (statements.length > 0) {
      try {
        await db.batch(statements.map((statement) => db.prepare(statement)));
      } catch (cause) {
        throw new Error(`D1 fixture migration failed: ${file}`, { cause });
      }
    }
    // A legacy upgrade test seeds v1 rows before applying the rest of the migrations.
    if (index === 0) await afterFirstMigration?.(db);
  }
}
