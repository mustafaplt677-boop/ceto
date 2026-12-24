import { asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { infoRules } from "@/db/schema";
import { handle, positiveInt, readBody, requireAdmin, text } from "@/lib/api";
import { ensureBootstrap } from "@/lib/bootstrap";
import { ApiError } from "@/lib/errors";
import { logEvent } from "@/lib/logs";
import { broadcast } from "@/lib/realtime";
import type { InfoRuleRow } from "@/lib/types";

export const dynamic = "force-dynamic";

const MAX_RULES = 100;

async function listRules() {
  const rules: InfoRuleRow[] = await db
    .select({
      id: infoRules.id,
      text: infoRules.text,
      sortOrder: infoRules.sortOrder,
      isActive: infoRules.isActive,
    })
    .from(infoRules)
    .orderBy(asc(infoRules.sortOrder), asc(infoRules.id));
  return { rules };
}

export async function GET() {
  return handle(async () => {
    await requireAdmin();
    await ensureBootstrap();
    return listRules();
  });
}

type DraftRule = { id: number | null; text: string; isActive: boolean };

/** Body: { rules: [{ id?, text, isActive }] } — replaces the ordered rule list. */
export async function POST(request: Request) {
  return handle(async () => {
    const body = await readBody(request);
    const admin = await requireAdmin();
    if (!Array.isArray(body.rules)) throw new ApiError(400, "Kural listesi gönderilmedi.");
    if (body.rules.length > MAX_RULES) throw new ApiError(400, `En fazla ${MAX_RULES} bilgilendirme kuralı eklenebilir.`);

    const drafts: DraftRule[] = [];
    const seen = new Set<number>();
    for (const raw of body.rules as unknown[]) {
      if (!raw || typeof raw !== "object") throw new ApiError(400, "Geçersiz kural kaydı.");
      const item = raw as Record<string, unknown>;
      const ruleText = text(item.text, 500);
      if (!ruleText) throw new ApiError(400, "Kural metni boş olamaz.");
      let id: number | null = null;
      if (item.id !== undefined && item.id !== null) {
        id = positiveInt(item.id);
        if (!id) throw new ApiError(400, "Geçersiz kural kimliği.");
        if (seen.has(id)) throw new ApiError(400, "Aynı kural birden fazla kez gönderildi.");
        seen.add(id);
      }
      drafts.push({ id, text: ruleText, isActive: item.isActive !== false });
    }

    await db.transaction(async (tx) => {
      const existing = await tx.select({ id: infoRules.id }).from(infoRules);
      const existingIds = new Set(existing.map((r) => r.id));
      for (const draft of drafts) {
        if (draft.id !== null && !existingIds.has(draft.id)) {
          throw new ApiError(400, "Kural listesi güncel değil; sayfayı yenileyip tekrar deneyin.");
        }
      }
      const keepIds = drafts.map((d) => d.id).filter((id): id is number => id !== null);
      if (keepIds.length === 0) {
        if (existingIds.size > 0) await tx.delete(infoRules);
      } else {
        const removed = [...existingIds].filter((id) => !keepIds.includes(id));
        if (removed.length > 0) await tx.delete(infoRules).where(inArray(infoRules.id, removed));
      }
      const now = new Date();
      for (let i = 0; i < drafts.length; i += 1) {
        const draft = drafts[i];
        if (draft.id !== null) {
          await tx
            .update(infoRules)
            .set({ text: draft.text, isActive: draft.isActive, sortOrder: i, updatedAt: now })
            .where(eq(infoRules.id, draft.id));
        } else {
          await tx.insert(infoRules).values({ text: draft.text, isActive: draft.isActive, sortOrder: i });
        }
      }
    });

    await logEvent({
      userId: admin.id,
      username: admin.username,
      actorRole: "admin",
      category: "settings",
      action: "info_rules_updated",
      description: `${admin.username} bilgilendirme kurallarını güncelledi (${drafts.length} kural, ${drafts.filter((d) => d.isActive).length} aktif).`,
      meta: { count: drafts.length },
    });
    await Promise.all([broadcast("game", "refresh", {}), broadcast("admin", "refresh", {})]);
    return listRules();
  });
}
