import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { infoRules, paymentMethods, settings, users } from "@/db/schema";
import { hashPassword } from "./password";

const DEFAULT_INFO_RULES = [
  "Kutular katılımcı sayısına göre oluşturulur; her yeni katılımcı tabloya katılımcı başına kare ekler.",
  "Oyuna katılmak ücretsizdir; oyuncular 'Oyuna Katıl' butonuyla tura katılır.",
  "Minimum katılımcı sayısına ulaşıldığında ek katılım süresi başlar; bu sürede yeni oyuncular katılabilir.",
  "Ek katılım süresi bitince kare seçimi açılır; seçimi oyuncular manuel tıklama veya rastgele seçimle kendileri yapar.",
  "Boş kareler seçim süresi boyunca oyuncular tarafından alınabilir; sistem otomatik kutu dağıtmaz.",
  "Aynı kare birden fazla kullanıcı tarafından satın alınamaz.",
  "Kazanan sistem tarafından güvenli rastgele yöntemle belirlenir.",
  "Kasa ve ödül dağıtımı admin ayarlarındaki oranlara göre yapılır.",
];

let pending: Promise<void> | null = null;

/** Creates the settings row, default announcement rules, payment methods and the first admin. */
export function ensureBootstrap() {
  pending ??= bootstrap().catch((error) => {
    pending = null;
    throw error;
  });
  return pending;
}

async function bootstrap() {
  await db.transaction(async (tx) => {
    // Serialise first-run seeding when several server instances start at the same time.
    await tx.execute(sql`select pg_advisory_xact_lock(${20_250_126})`);
    // Seed defaults only on a brand-new database so admin edits (including deleting every rule) stay respected.
    const insertedSettings = await tx.insert(settings).values({ id: 1 }).onConflictDoNothing().returning({ id: settings.id });
    const fresh = insertedSettings.length > 0;

    if (fresh) {
      const [rule] = await tx.select({ id: infoRules.id }).from(infoRules).limit(1);
      if (!rule) {
        await tx
          .insert(infoRules)
          .values(DEFAULT_INFO_RULES.map((text, index) => ({ text, sortOrder: index })));
      }

      const [method] = await tx.select({ id: paymentMethods.id }).from(paymentMethods).limit(1);
      if (!method) {
        await tx.insert(paymentMethods).values([
          {
            name: "Bitcoin",
            network: "BTC",
            address: "",
            description: "BTC ağı üzerinden gönderilecek ödeme adresi.",
            isActive: false,
            sortOrder: 0,
          },
          {
            name: "Tether",
            network: "USDT TRC20",
            address: "",
            description: "TRON (TRC20) ağı üzerinden gönderilecek USDT adresi.",
            isActive: false,
            sortOrder: 1,
          },
        ]);
      }
    }

    const [admin] = await tx.select({ id: users.id }).from(users).where(eq(users.role, "admin")).limit(1);
    if (admin) return;

    const username = process.env.ADMIN_USERNAME?.trim() || "admin";
    const password = process.env.ADMIN_PASSWORD || "WoltAdmin2026!";
    await tx
      .insert(users)
      .values({
        username,
        usernameKey: username.toLowerCase(),
        passwordHash: await hashPassword(password),
        fullName: "Sistem Yöneticisi",
        phone: "-",
        role: "admin",
      })
      .onConflictDoNothing();
  });
}
