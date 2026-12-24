import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { paymentMethods } from "@/db/schema";
import { handle, requireUser } from "@/lib/api";
import { getSettings } from "@/lib/game";

export const dynamic = "force-dynamic";

/** Active payment methods and the payment note, for signed-in members. */
export async function GET() {
  return handle(async () => {
    await requireUser();
    const [methods, config] = await Promise.all([
      db
        .select({
          id: paymentMethods.id,
          name: paymentMethods.name,
          network: paymentMethods.network,
          address: paymentMethods.address,
          description: paymentMethods.description,
        })
        .from(paymentMethods)
        .where(eq(paymentMethods.isActive, true))
        .orderBy(asc(paymentMethods.sortOrder), asc(paymentMethods.id)),
      getSettings(),
    ]);
    return { methods, paymentNote: config.paymentNote };
  });
}
