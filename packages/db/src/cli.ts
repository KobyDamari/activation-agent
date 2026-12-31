// Run through `pnpm db:migrate` and `pnpm db:seed`.
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { connect } from "./client.js";
import { SEED_CUSTOMERS, seed } from "./seed.js";

const command = process.argv[2];
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set. Add it to .env (see .env.example).");

if (command === "migrate") {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));
    await migrate(drizzle(client), { migrationsFolder });
  } finally {
    await client.end();
  }
  console.log("Migrations applied.");
} else if (command === "seed") {
  const { db, close } = connect(url);
  try {
    await seed(db);
  } finally {
    await close();
  }
  console.log(`Seeded ${SEED_CUSTOMERS.length} fictional customers.`);
} else {
  throw new Error(`Unknown command: ${command}. Use migrate or seed.`);
}
