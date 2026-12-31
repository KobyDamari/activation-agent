import type { Db } from "./client.js";
import { customers } from "./schema.js";

/** Fictional customers. Nothing here says why they are stuck. */
export const SEED_CUSTOMERS: (typeof customers.$inferInsert & { id: string })[] = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    name: "Juniper Street Bakery",
    businessType: "bakery",
    budgetLimit: 30_000,
    setupState: { profileComplete: true, paymentMethodAdded: true, videoUploaded: false },
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    name: "Tidewater Bike Repair",
    businessType: "bike repair shop",
    budgetLimit: 15_000,
    setupState: { profileComplete: true, paymentMethodAdded: false, videoUploaded: true },
  },
  {
    id: "00000000-0000-4000-8000-000000000003",
    name: "Foxglove Yoga Studio",
    businessType: "yoga studio",
    budgetLimit: 50_000,
    setupState: { profileComplete: false, paymentMethodAdded: false, videoUploaded: false },
  },
];

/** Safe to run again: existing customers are left as they are. */
export async function seed(db: Db): Promise<void> {
  await db.insert(customers).values(SEED_CUSTOMERS).onConflictDoNothing();
}
