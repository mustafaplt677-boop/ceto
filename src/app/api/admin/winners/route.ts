import { and, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { handle, pageParams, requireAdmin } from "@/lib/api";
import { likePattern } from "@/lib/queries";
import type { Paged, RoundPayoutPlace, WinnerRow } from "@/lib/types";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function turkeyDate(value: string | null, time: string) {
  if (!value || !DATE_RE.test(value)) return null;
  const date = new Date(`${value}T${time}+03:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function resultRows<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  return ((raw as { rows?: T[] }).rows ?? []) as T[];
}

function toPlace(value: unknown): RoundPayoutPlace | null {
  const place = String(value ?? "");
  return place === "full" || place === "lucky1" || place === "lucky2" || place === "lucky3"
    ? place
    : null;
}

function toIso(value: unknown, fallback: unknown) {
  const raw = value ?? fallback;
  return raw instanceof Date ? raw.toISOString() : new Date(String(raw)).toISOString();
}

/**
 * Winner history (search + date filters). Payout lines come from round_distributions.payouts so
 * consolation rounds list every lucky recipient with their own square and amount instead of
 * showing the drawn square under one primary user.
 */
export async function GET(request: Request) {
  return handle(async () => {
    await requireAdmin();
    const params = new URL(request.url).searchParams;
    const { page, pageSize, offset } = pageParams(params, 25);

    const conditions: SQL[] = [];
    const from = turkeyDate(params.get("from"), "00:00:00.000");
    const to = turkeyDate(params.get("to"), "23:59:59.999");
    if (from) conditions.push(sql`coalesce(p.drawn_at, p.ends_at) >= ${from}`);
    if (to) conditions.push(sql`coalesce(p.drawn_at, p.ends_at) <= ${to}`);

    const q = params.get("q")?.trim();
    if (q) {
      const pattern = likePattern(q.slice(0, 60));
      if (/^\d+$/.test(q)) {
        conditions.push(sql`(p.round_id = ${Number(q)} or p.username ilike ${pattern})`);
      } else {
        conditions.push(sql`(p.username ilike ${pattern} or p.full_name ilike ${pattern})`);
      }
    }
    const filter = conditions.length ? and(...conditions) : undefined;
    const where = filter ? sql`where ${filter}` : sql``;

    const base = sql`
      with payout_rows as (
        select
          r.id as round_id,
          coalesce(nullif(p_element->>'userId', '')::int, r.winner_user_id) as user_id,
          coalesce(nullif(p_element->>'username', ''), u.username) as username,
          u.full_name as full_name,
          coalesce(nullif(p_element->>'cell', '')::int, 0) as cell,
          coalesce(nullif(p_element->>'amount', '')::int, 0) as prize,
          p_element->>'place' as place,
          r.drawn_at,
          r.ends_at
        from public.rounds r
        join public.round_distributions rd on rd.round_id = r.id
        cross join lateral jsonb_array_elements(
          case when jsonb_typeof(rd.payouts) = 'array' then rd.payouts else '[]'::jsonb end
        ) as p_element
        left join public.users u on u.id = nullif(p_element->>'userId', '')::int
        where r.status = 'drawn'
          and jsonb_array_length(
            case when jsonb_typeof(rd.payouts) = 'array' then rd.payouts else '[]'::jsonb end
          ) > 0

        union all

        select
          r.id,
          fb.user_id,
          u.username,
          u.full_name,
          fb.cell,
          fb.amount,
          fb.place,
          r.drawn_at,
          r.ends_at
        from public.rounds r
        left join public.round_distributions rd on rd.round_id = r.id
        cross join lateral (
          values
            (
              (case when rd.outcome = 'consolation' then 'lucky1' else 'full' end)::text,
              case when rd.outcome = 'consolation' then rd.lucky1_user_id else r.winner_user_id end,
              case when rd.outcome = 'consolation' then rd.lucky1_cell else coalesce(r.winning_cell, 0) end,
              case when rd.outcome = 'consolation' then rd.lucky1_payout else coalesce(nullif(rd.winner_payout, 0), r.prize, 0) end
            ),
            ('lucky2'::text, rd.lucky2_user_id, rd.lucky2_cell, rd.lucky2_payout),
            ('lucky3'::text, rd.lucky3_user_id, rd.lucky3_cell, rd.lucky3_payout)
        ) as fb(place, user_id, cell, amount)
        join public.users u on u.id = fb.user_id
        where r.status = 'drawn'
          and fb.user_id is not null
          and fb.amount > 0
          and (
            rd.id is null
            or rd.payouts is null
            or jsonb_array_length(
              case when jsonb_typeof(rd.payouts) = 'array' then rd.payouts else '[]'::jsonb end
            ) = 0
          )
      )
    `;

    const [rowsRaw, countRaw] = await Promise.all([
      db.execute(sql`
        ${base}
        select p.round_id, p.user_id, p.username, p.cell, p.prize, p.place, p.drawn_at, p.ends_at
        from payout_rows p
        ${where}
        order by coalesce(p.drawn_at, p.ends_at) desc, p.round_id desc,
          case p.place when 'full' then 0 when 'lucky1' then 1 when 'lucky2' then 2 when 'lucky3' then 3 else 4 end,
          p.cell asc
        limit ${pageSize} offset ${offset}
      `),
      db.execute(sql`
        ${base}
        select count(*)::int as total
        from payout_rows p
        ${where}
      `),
    ]);

    const rows: WinnerRow[] = resultRows<{
      round_id: number;
      user_id: number | null;
      username: string | null;
      cell: number | null;
      prize: number | null;
      place: string | null;
      drawn_at: string | Date | null;
      ends_at: string | Date | null;
    }>(rowsRaw).map((row) => ({
      roundId: Number(row.round_id),
      userId: Number(row.user_id ?? 0),
      username: String(row.username ?? ""),
      winningCell: Number(row.cell ?? 0),
      prize: Number(row.prize ?? 0),
      place: toPlace(row.place),
      drawnAt: toIso(row.drawn_at, row.ends_at),
    }));

    const data: Paged<WinnerRow> = {
      rows,
      total: Number(resultRows<{ total: number }>(countRaw)[0]?.total ?? 0),
      page,
      pageSize,
    };
    return data;
  });
}
