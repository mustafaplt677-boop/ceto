import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { rounds, users } from "@/db/schema";
import { handle, requireAdmin } from "@/lib/api";
import { phaseAt } from "@/lib/constants";
import { countParticipants, getLatestRound, getSettings } from "@/lib/game";
import { realtimeConfigured } from "@/lib/realtime";
import { getTickerState } from "@/lib/ticker";
import type { SystemCheck, SystemStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

async function pingDatabase(): Promise<SystemStatus["database"]> {
  const started = Date.now();
  try {
    const raw: unknown = await db.execute(sql`select now() as now`);
    const rows = Array.isArray(raw)
      ? (raw as Record<string, unknown>[])
      : ((raw as { rows?: Record<string, unknown>[] }).rows ?? []);
    const value = rows[0]?.now;
    const serverTime =
      value instanceof Date ? value.toISOString() : value ? new Date(String(value)).toISOString() : null;
    return { ok: true, latencyMs: Date.now() - started, serverTime, error: null };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      serverTime: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Live infrastructure and game health snapshot for the Back Office. */
export async function GET() {
  return handle(async () => {
    await requireAdmin();

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? "";
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
    const realtime = realtimeConfigured();

    const [database, config, latest, lastWinnerRows, roundCounts, totalRows] = await Promise.all([
      pingDatabase(),
      getSettings(),
      getLatestRound(),
      db
        .select({
          roundId: rounds.id,
          username: users.username,
          cell: rounds.winningCell,
          prize: rounds.prize,
          drawnAt: rounds.drawnAt,
        })
        .from(rounds)
        .innerJoin(users, eq(users.id, rounds.winnerUserId))
        .orderBy(desc(rounds.drawnAt), desc(rounds.id))
        .limit(1),
      db
        .select({
          open: sql<number>`coalesce(sum(case when ${rounds.status} = 'open' then 1 else 0 end), 0)::int`,
        })
        .from(rounds),
      db.select({ total: sql<number>`count(*)::int` }).from(rounds),
    ]);

    const now = Date.now();
    const ticker = getTickerState();
    const tickerFresh = ticker.lastTickAt !== null && now - ticker.lastTickAt < 15_000;

    let activeRound: SystemStatus["game"]["activeRound"] = null;
    if (latest) {
      const participants = await countParticipants(latest.id);
      activeRound = {
        id: latest.id,
        status: latest.status,
        phase: phaseAt(now, {
          selectionEndsAt: latest.selectionEndsAt.getTime(),
          drawAt: latest.drawAt.getTime(),
          endsAt: latest.endsAt.getTime(),
          status: latest.status,
          purchaseOpen: latest.purchaseOpenedAt !== null,
        }),
        soldCount: latest.soldCount,
        participants,
        minParticipants: latest.minParticipants,
        endsAt: latest.endsAt.getTime(),
      };
    }

    const winnerRow = lastWinnerRows[0];
    const lastWinner = winnerRow
      ? {
          roundId: winnerRow.roundId,
          username: winnerRow.username,
          cell: winnerRow.cell ?? 0,
          prize: winnerRow.prize,
          drawnAt: (winnerRow.drawnAt ?? new Date()).toISOString(),
        }
      : null;

    const checks: SystemCheck[] = [
      {
        name: "Veritabanı bağlantısı (PostgreSQL / Supabase)",
        ok: database.ok,
        detail: database.ok
          ? `Bağlantı başarılı, gecikme ${database.latencyMs} ms.`
          : `Bağlantı hatası: ${database.error ?? "bilinmeyen hata"}`,
      },
      {
        name: "Supabase bağlantı bilgileri (URL + Anon Key)",
        ok: Boolean(supabaseUrl && anonKey),
        detail:
          supabaseUrl && anonKey
            ? "NEXT_PUBLIC_SUPABASE_URL ve NEXT_PUBLIC_SUPABASE_ANON_KEY tanımlı."
            : "NEXT_PUBLIC_SUPABASE_URL veya NEXT_PUBLIC_SUPABASE_ANON_KEY eksik.",
      },
      {
        name: "Supabase Service Role anahtarı (yalnızca sunucu)",
        ok: Boolean(serviceKey),
        detail: serviceKey
          ? "SUPABASE_SERVICE_ROLE_KEY tanımlı; frontend'e gönderilmez."
          : "SUPABASE_SERVICE_ROLE_KEY tanımlı değil; sunucu tarafı yayınlar kapalı.",
      },
      {
        name: "Supabase Realtime yayını",
        ok: realtime,
        detail: realtime
          ? "Canlı yayın açık; istemciler anlık güncellenir."
          : "Realtime yapılandırılmadı; istemciler yoklama ile güncellenir.",
      },
      {
        name: "API sağlık durumu",
        ok: true,
        detail: "API isteklerine yanıt veriyor.",
      },
      {
        name: "Arka plan zamanlayıcısı (ticker)",
        ok: tickerFresh,
        detail: tickerFresh
          ? `Son tetikleme ${Math.max(0, Math.round((now - (ticker.lastTickAt ?? now)) / 1000))} sn önce.`
          : ticker.lastError
            ? `Son hata: ${ticker.lastError}`
            : "Sunucu içi zamanlayıcı bu ortamda çalışmıyor; /api/state istekleri ve isteğe bağlı Vercel Cron (/api/cron/tick) turları senkronlar.",
      },
      {
        name: "Oyun durumu",
        ok: config.roundsRunning ? activeRound?.status === "open" : true,
        detail: !config.roundsRunning
          ? "Turlar yönetici tarafından durduruldu."
          : activeRound
            ? activeRound.status === "open"
              ? `El #${activeRound.id} açık; ${activeRound.participants}/${activeRound.minParticipants} katılımcı.`
              : `El #${activeRound.id} durumu: ${activeRound.status}.`
            : "Aktif el bulunamadı.",
      },
    ];

    const warnings: string[] = [];
    if (!database.ok) warnings.push(`Veritabanına bağlanılamıyor: ${database.error ?? "bilinmeyen hata"}`);
    const missingEnv = [
      !supabaseUrl ? "NEXT_PUBLIC_SUPABASE_URL" : null,
      !anonKey ? "NEXT_PUBLIC_SUPABASE_ANON_KEY" : null,
      !serviceKey ? "SUPABASE_SERVICE_ROLE_KEY" : null,
    ].filter((name): name is string => name !== null);
    if (missingEnv.length > 0) warnings.push(`Eksik ortam değişkenleri: ${missingEnv.join(", ")}.`);
    if (!realtime) warnings.push("Realtime yapılandırılmadığı için canlı güncellemeler yoklama ile çalışıyor.");
    if (!tickerFresh) {
      warnings.push(
        "Sunucu içi zamanlayıcı son 15 saniyede tetiklenmedi (serverless ortamda beklenen durumdur); turlar /api/state istekleri ve varsa Vercel Cron ile senkronlanır.",
      );
    }
    if (config.maintenanceMode) warnings.push("Bakım modu açık: kare satın alınamaz ve yeni el başlatılmaz.");
    if (config.roundsRunning && activeRound?.status !== "open") {
      warnings.push("Turlar açık ancak aktif el bulunamadı; bir sonraki senkronda otomatik oluşturulacak.");
    }
    if (ticker.lastError) warnings.push(`Zamanlayıcı son hatası: ${ticker.lastError}`);

    const data: SystemStatus = {
      now: new Date(now).toISOString(),
      database,
      supabase: {
        urlConfigured: Boolean(supabaseUrl),
        anonKeyConfigured: Boolean(anonKey),
        serviceKeyConfigured: Boolean(serviceKey),
        realtimeConfigured: realtime,
      },
      runtime: {
        node: process.version,
        environment: process.env.NODE_ENV ?? "unknown",
        vercelEnv: process.env.VERCEL_ENV ?? null,
        region: process.env.VERCEL_REGION ?? null,
        deploymentUrl: process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null,
        commit: process.env.VERCEL_GIT_COMMIT_SHA ? process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 7) : null,
        uptimeSeconds: Math.round(process.uptime()),
      },
      game: {
        running: config.roundsRunning,
        maintenanceMode: config.maintenanceMode,
        maintenanceMessage: config.maintenanceMessage,
        tickerLastTickAt: ticker.lastTickAt,
        tickerLastError: ticker.lastError,
        activeRound,
        lastWinner,
        totalRounds: totalRows[0]?.total ?? 0,
        openRounds: roundCounts[0]?.open ?? 0,
      },
      checks,
      warnings,
      lastCheckAt: new Date(now).toISOString(),
    };
    return data;
  });
}
