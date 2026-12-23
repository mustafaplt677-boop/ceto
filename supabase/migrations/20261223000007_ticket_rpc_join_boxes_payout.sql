-- ============================================================================
-- Wolt Tombala - Ticket tekil kayit, atomik RPC, otomatik kutu dagitimi,
-- ek katilim suresi ve teselli odulu (23.12.2026)
-- ============================================================================
-- Idempotent ve veri kaybi olmayan migration:
--  * Mevcut tablo/kolonlar korunur; yalnizca eksik kolon/indeks/fonksiyon eklenir.
--  * tickets: bir oyuncu + bir el icin tek satir; kareler `cells integer[]`
--    dizisinde tutulur (eski satirlar `cells = array[cell]` olarak doldurulur).
--    DB tetikleyicisi ayni karenin elde iki kez sahiplenilmesini engeller.
--  * transactions: `request_id` (idempotentlik) + `cells` (hareketin kareleri).
--  * buy_boxes(...) ve distribute_auto_boxes(...) SECURITY DEFINER RPC'leri
--    yalnizca service_role/sunucu icin acilir; anon/authenticated erisemez.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) settings: yeni ayar kolonlari
-- ---------------------------------------------------------------------------
alter table public.settings add column if not exists extra_join_ms integer not null default 30000;
alter table public.settings add column if not exists total_auto_boxes integer not null default 50;
alter table public.settings add column if not exists box_numbering_method text not null default 'sequential';
alter table public.settings add column if not exists allow_free_box_selection boolean not null default true;
alter table public.settings add column if not exists tie_break_method text not null default 'lower_first';
alter table public.settings add column if not exists allow_multi_prize boolean not null default true;
alter table public.settings add column if not exists winner_share_method text not null default 'equal';

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'settings' and column_name = 'lucky1_percentage'
  ) then
    alter table public.settings add column lucky1_percentage integer not null default 30;
    alter table public.settings add column lucky2_percentage integer not null default 18;
    alter table public.settings add column lucky3_percentage integer not null default 12;
    -- Varsayilan ayarlarda teselli grubu: kasa 30 + 1. 30 + 2. 18 + 3. 12 + havuz 10 = 100
    update public.settings
       set no_winner_house_percentage = 30,
           no_winner_carry_percentage = 10,
           lucky1_percentage = 30,
           lucky2_percentage = 18,
           lucky3_percentage = 12
     where id = 1;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2) rounds: el basinda alinan yeni ayar fotograflari ve asamalar
-- ---------------------------------------------------------------------------
alter table public.rounds add column if not exists extra_join_ends_at timestamptz;
alter table public.rounds add column if not exists boxes_distributed_at timestamptz;
alter table public.rounds add column if not exists extra_join_ms integer;
alter table public.rounds add column if not exists total_auto_boxes integer;
alter table public.rounds add column if not exists box_numbering_method text;
alter table public.rounds add column if not exists allow_free_box_selection boolean;
alter table public.rounds add column if not exists lucky1_percentage integer;
alter table public.rounds add column if not exists lucky2_percentage integer;
alter table public.rounds add column if not exists lucky3_percentage integer;
alter table public.rounds add column if not exists tie_break_method text;
alter table public.rounds add column if not exists allow_multi_prize boolean;
alter table public.rounds add column if not exists winner_share_method text;

-- ---------------------------------------------------------------------------
-- 3) round_distributions: teselli odulu ve coklu odeme detayi
-- ---------------------------------------------------------------------------
alter table public.round_distributions add column if not exists lucky1_percentage integer not null default 0;
alter table public.round_distributions add column if not exists lucky2_percentage integer not null default 0;
alter table public.round_distributions add column if not exists lucky3_percentage integer not null default 0;
alter table public.round_distributions add column if not exists lucky1_user_id integer references public.users(id);
alter table public.round_distributions add column if not exists lucky1_cell integer;
alter table public.round_distributions add column if not exists lucky1_payout integer not null default 0;
alter table public.round_distributions add column if not exists lucky2_user_id integer references public.users(id);
alter table public.round_distributions add column if not exists lucky2_cell integer;
alter table public.round_distributions add column if not exists lucky2_payout integer not null default 0;
alter table public.round_distributions add column if not exists lucky3_user_id integer references public.users(id);
alter table public.round_distributions add column if not exists lucky3_cell integer;
alter table public.round_distributions add column if not exists lucky3_payout integer not null default 0;
alter table public.round_distributions add column if not exists payouts jsonb;

-- ---------------------------------------------------------------------------
-- 4) tickets: tekil satir + kare dizisi + surum (artimli akis) + tekillik
-- ---------------------------------------------------------------------------
alter table public.tickets add column if not exists cells integer[] not null default '{}';

update public.tickets
   set cells = array[cell]
 where (cells is null or cardinality(cells) = 0)
   and cell is not null;

-- Yeni tekil satirlarda `cell` bos kalir; eski satirlarda tarihsel deger korunur.
alter table public.tickets alter column cell drop not null;

create index if not exists tickets_round_user_idx on public.tickets (round_id, user_id);

create sequence if not exists public.tickets_version_seq;
alter table public.tickets add column if not exists version bigint not null default nextval('public.tickets_version_seq');
alter sequence public.tickets_version_seq owned by public.tickets.version;

create or replace function public.tickets_before_write() returns trigger
language plpgsql
as $$
declare
  v_dup integer;
begin
  if NEW.cells is null or cardinality(NEW.cells) = 0 then
    if NEW.cell is not null then
      NEW.cells := array[NEW.cell];
    else
      raise exception 'tickets.cells bos olamaz' using errcode = '23514';
    end if;
  end if;

  if cardinality(NEW.cells) <> (select count(distinct x)::int from unnest(NEW.cells) as x) then
    raise exception 'Ayni kutu bir kayitta birden fazla kez olamaz' using errcode = '23505';
  end if;

  -- Ayni el icin yazmalari siraya sokar; kare sahipligi yarisini kesin olarak engeller.
  perform pg_advisory_xact_lock(982451653, NEW.round_id);

  select x into v_dup
    from unnest(NEW.cells) as x
   where exists (
     select 1
       from public.tickets t
      where t.round_id = NEW.round_id
        and t.id <> coalesce(NEW.id, -1)
        and (
          x = any(t.cells)
          or (t.cell is not null and cardinality(t.cells) = 0 and t.cell = x)
        )
   )
   limit 1;

  if v_dup is not null then
    raise exception 'Kutu % bu elde zaten baska bir oyuncuya ait', v_dup using errcode = '23505';
  end if;

  NEW.cells := array(select distinct unnest(NEW.cells) as c order by c);
  NEW.version := nextval('public.tickets_version_seq');
  return NEW;
end;
$$;

drop trigger if exists tickets_before_write on public.tickets;
create trigger tickets_before_write
  before insert or update of cells, cell, round_id on public.tickets
  for each row execute function public.tickets_before_write();

-- ---------------------------------------------------------------------------
-- 5) transactions: idempotent istek anahtari + toplu kare dizisi
-- ---------------------------------------------------------------------------
alter table public.transactions add column if not exists request_id text;
alter table public.transactions add column if not exists cells integer[] not null default '{}';

-- Ayni kullanici + ayni istek anahtari ikinci kez finansal hareket yazamaz.
create unique index if not exists transactions_user_request_idx
  on public.transactions (user_id, request_id) where request_id is not null;

create index if not exists transactions_round_type_idx on public.transactions (round_id, type);

-- ---------------------------------------------------------------------------
-- 6) RPC: buy_boxes - atomik kare secimi + bakiye + ticket + tek hareket
--    Donus: jsonb { ok, status?, message?, duplicate?, cells[], ticketCells[],
--                   balance, participants }
-- ---------------------------------------------------------------------------
create or replace function public.buy_boxes(
  p_user_id integer,
  p_round_id integer,
  p_cells integer[],
  p_random_count integer,
  p_request_id text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_round record;
  v_user record;
  v_existing_tx record;
  v_participant integer;
  v_participants integer;
  v_capacity integer;
  v_taken integer[];
  v_owned integer[];
  v_owned_count integer;
  v_free_count integer;
  v_count integer;
  v_pick integer[];
  v_cost integer;
  v_balance integer;
  v_target_id integer;
  v_ticket_cells integer[];
  v_bad integer;
  v_bad_reason text;
  v_request text;
begin
  v_request := nullif(btrim(coalesce(p_request_id, '')), '');
  if v_request is null then
    return jsonb_build_object('ok', false, 'status', 400, 'message', 'Eksik istek kimliği.');
  end if;

  -- El bazli kilit: ayni elde kutu secimi / dagitim sirali ilerler, farkli eller paralel.
  perform pg_advisory_xact_lock(982451653, p_round_id);

  -- Idempotentlik: ayni istek anahtari daha once islendiyse yeniden ucretlendirme.
  select id into v_existing_tx
    from public.transactions
   where user_id = p_user_id and request_id = v_request
   limit 1;
  if found then
    select coalesce(array_agg(distinct c order by c), '{}') into v_ticket_cells
      from public.tickets t
      cross join lateral unnest(case when cardinality(t.cells) > 0 then t.cells else array[t.cell] end) as c
     where t.round_id = p_round_id and t.user_id = p_user_id and c is not null;
    return jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'cells', '[]'::jsonb,
      'ticketCells', to_jsonb(v_ticket_cells),
      'balance', (select balance from public.users where id = p_user_id),
      'participants', (select count(distinct user_id)::int from public.round_participants where round_id = p_round_id)
    );
  end if;

  select * into v_round from public.rounds where id = p_round_id for share;
  if not found then
    return jsonb_build_object('ok', false, 'status', 404, 'message', 'El bulunamadı.');
  end if;
  if exists (select 1 from public.settings where id = 1 and maintenance_mode) then
    return jsonb_build_object('ok', false, 'status', 503, 'message', 'Sistem bakım çalışmasında. Kısa süre sonra tekrar deneyin.');
  end if;
  if v_round.status <> 'open' then
    return jsonb_build_object('ok', false, 'status', 409, 'message', 'Seçim süresi doldu. Yeni eli bekleyin.');
  end if;
  if v_round.purchase_opened_at is null then
    if v_round.extra_join_ends_at is not null then
      return jsonb_build_object('ok', false, 'status', 409, 'message', 'Ek katılım süresi devam ediyor; kare seçimi süre bitince açılacak.');
    end if;
    return jsonb_build_object('ok', false, 'status', 409, 'message', 'Satın alma henüz açılmadı.');
  end if;
  if now() >= v_round.selection_ends_at then
    return jsonb_build_object('ok', false, 'status', 409, 'message', 'Seçim süresi doldu. Yeni eli bekleyin.');
  end if;
  -- Bosta kutu secimi kapatildiysa oyuncular yalnizca otomatik dagitimdaki kutularla oynar.
  if coalesce(v_round.allow_free_box_selection, true) = false then
    return jsonb_build_object('ok', false, 'status', 409,
      'message', 'Bu elde boşta kutu seçimi kapalıdır; otomatik kutu hakkınız tanımlanmıştır.');
  end if;

  select * into v_user from public.users where id = p_user_id for update;
  if not found or v_user.status <> 'active' then
    return jsonb_build_object('ok', false, 'status', 403, 'message', 'Hesabınız aktif değil.');
  end if;
  if v_user.role = 'admin' then
    return jsonb_build_object('ok', false, 'status', 403, 'message', 'Yönetici hesapları oyuna katılamaz.');
  end if;

  select count(distinct user_id)::int into v_participants
    from public.round_participants where round_id = p_round_id;
  select 1 into v_participant
    from public.round_participants
   where round_id = p_round_id and user_id = p_user_id
   limit 1;
  if v_participant is null then
    return jsonb_build_object('ok', false, 'status', 409, 'message', 'Kare seçebilmek için önce ''Oyuna Katıl'' butonuna basın.');
  end if;

  -- Dinamik kapasite: minimum katilimciya ulasildiysa katilimci * katilimci basina kare; asla kuculmez.
  if v_round.boxes_per_participant is not null then
    v_capacity := case
      when v_participants >= coalesce(v_round.min_participants, 0)
        then v_round.boxes_per_participant * v_participants
      else 0
    end;
  else
    v_capacity := coalesce(v_round.capacity, 1250);
  end if;
  v_capacity := greatest(v_capacity, coalesce(v_round.capacity, 0));
  if v_capacity > coalesce(v_round.capacity, 0) then
    update public.rounds set capacity = v_capacity where id = p_round_id;
  end if;

  -- Kullanicinin bu eldeki tum kareleri (eski coklu satir + yeni tekil satir uyumlu).
  select coalesce(array_agg(distinct c order by c), '{}') into v_owned
    from public.tickets t
    cross join lateral unnest(case when cardinality(t.cells) > 0 then t.cells else array[t.cell] end) as c
   where t.round_id = p_round_id and t.user_id = p_user_id and c is not null;
  v_owned_count := coalesce(cardinality(v_owned), 0);

  if v_round.max_boxes_per_player is not null and v_owned_count >= v_round.max_boxes_per_player then
    return jsonb_build_object('ok', false, 'status', 409,
      'message', format('Bu elde en fazla %s kare alabilirsiniz (mevcut: %s).', v_round.max_boxes_per_player, v_owned_count));
  end if;

  select coalesce(array_agg(distinct c order by c), '{}') into v_taken
    from public.tickets t
    cross join lateral unnest(case when cardinality(t.cells) > 0 then t.cells else array[t.cell] end) as c
   where t.round_id = p_round_id and c is not null;

  if p_cells is not null and cardinality(p_cells) > 0 then
    select c,
           case
             when c is null or c < 1 or c > v_capacity then 'out'
             when c = any(coalesce(v_owned, '{}')) then 'own'
             else 'taken'
           end
      into v_bad, v_bad_reason
      from unnest(p_cells) as c
     where c is null or c < 1 or c > v_capacity or c = any(v_owned) or c = any(v_taken)
     limit 1;
    if found then
      if v_bad_reason = 'out' then
        return jsonb_build_object('ok', false, 'status', 409,
          'message', format('Kare %s tablo dışında.', coalesce(v_bad::text, 'geçersiz')));
      elsif v_bad_reason = 'own' then
        return jsonb_build_object('ok', false, 'status', 409,
          'message', format('Kare %s zaten sizde.', v_bad));
      end if;
      return jsonb_build_object('ok', false, 'status', 409,
        'message', format('Kare %s dolu (başka bir oyuncuya ait).', v_bad));
    end if;
    if cardinality(p_cells) <> (select count(distinct c)::int from unnest(p_cells) as c) then
      return jsonb_build_object('ok', false, 'status', 409, 'message', 'Aynı kare birden fazla kez seçilemez.');
    end if;
    if v_round.max_boxes_per_player is not null and v_owned_count + cardinality(p_cells) > v_round.max_boxes_per_player then
      return jsonb_build_object('ok', false, 'status', 409,
        'message', format('Bu elde en fazla %s kare alabilirsiniz (mevcut: %s).', v_round.max_boxes_per_player, v_owned_count));
    end if;
    v_pick := array(select distinct c from unnest(p_cells) as c order by c);
  else
    v_count := greatest(coalesce(p_random_count, 0), 0);
    if v_count = 0 then
      return jsonb_build_object('ok', false, 'status', 400, 'message', 'Geçersiz kare adedi.');
    end if;
    select count(*)::int into v_free_count
      from generate_series(1, v_capacity) g
     where not (g = any(coalesce(v_taken, '{}'))) and not (g = any(coalesce(v_owned, '{}')));
    if v_free_count = 0 then
      return jsonb_build_object('ok', false, 'status', 409, 'message', 'Tüm kareler satıldı.');
    end if;
    if v_round.max_boxes_per_player is not null then
      v_count := least(v_count, greatest(v_round.max_boxes_per_player - v_owned_count, 0));
    end if;
    if v_count <= 0 then
      return jsonb_build_object('ok', false, 'status', 409,
        'message', format('Bu elde en fazla %s kare alabilirsiniz (mevcut: %s).', v_round.max_boxes_per_player, v_owned_count));
    end if;
    v_count := least(v_count, v_free_count);
    select array_agg(g order by g) into v_pick
      from (
        select g
          from generate_series(1, v_capacity) g
         where not (g = any(coalesce(v_taken, '{}'))) and not (g = any(coalesce(v_owned, '{}')))
         order by random()
         limit v_count
      ) picked;
  end if;

  v_count := cardinality(v_pick);
  v_cost := v_count * v_round.price;
  if v_user.balance < v_cost then
    return jsonb_build_object('ok', false, 'status', 409,
      'message', format('Yetersiz bakiye: %s kredi gerekli, bakiyeniz %s.', v_cost, v_user.balance));
  end if;
  v_balance := v_user.balance - v_cost;

  update public.users set balance = v_balance where id = p_user_id;

  -- Tek ticket satiri: oyuncunun bu eldeki satiri varsa guncelle, yoksa olustur.
  select id into v_target_id
    from public.tickets
   where round_id = p_round_id and user_id = p_user_id
   order by (case when cardinality(cells) > 0 then 0 else 1 end), id
   limit 1;

  if v_target_id is not null then
    update public.tickets
       set cells = cells || v_pick,
           price = price + v_cost
     where id = v_target_id;
  else
    insert into public.tickets (round_id, user_id, cell, cells, price)
    values (p_round_id, p_user_id, null, v_pick, v_cost);
  end if;

  -- Kutu basina degil, istek basina tek finansal hareket (gercek para hareketi).
  insert into public.transactions (user_id, type, amount, balance_after, round_id, cell, cells, request_id, note)
  values (
    p_user_id,
    'purchase',
    -v_cost,
    v_balance,
    p_round_id,
    null,
    v_pick,
    v_request,
    format('El #%s: %s kare (%s)', p_round_id, v_count, array_to_string(v_pick, ','))
  );

  update public.rounds set sold_count = sold_count + v_count where id = p_round_id;

  select coalesce(array_agg(distinct c order by c), '{}') into v_ticket_cells
    from public.tickets t
    cross join lateral unnest(case when cardinality(t.cells) > 0 then t.cells else array[t.cell] end) as c
   where t.round_id = p_round_id and t.user_id = p_user_id and c is not null;

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'cells', to_jsonb(v_pick),
    'ticketCells', to_jsonb(v_ticket_cells),
    'balance', v_balance,
    'participants', v_participants
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 7) RPC: distribute_auto_boxes - ek katilim bitince otomatik kutu dagitimi
--    Her katilimciya katilim sirasina gore esit kota; bakiye yetmezse
--    alabildigi kadar. Bakiye + ticket + hareket tek transaction'da yazilir.
-- ---------------------------------------------------------------------------
create or replace function public.distribute_auto_boxes(p_round_id integer) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_round record;
  v_price integer;
  v_per integer;
  v_base integer;
  v_total_auto integer;
  v_max integer;
  v_quota integer;
  v_capacity integer;
  v_participants integer;
  v_next integer := 1;
  v_method text;
  v_sequential boolean;
  v_row record;
  v_balance integer;
  v_existing integer;
  v_take integer;
  v_cells integer[];
  v_cost integer;
  v_total integer := 0;
  v_users integer := 0;
begin
  perform pg_advisory_xact_lock(982451653, p_round_id);

  select * into v_round from public.rounds where id = p_round_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'El bulunamadı.');
  end if;
  if v_round.status <> 'open'
     or v_round.purchase_opened_at is not null
     or v_round.boxes_distributed_at is not null then
    return jsonb_build_object('ok', false, 'message', 'Kutu dağıtımı bu el için uygun değil.');
  end if;

  select count(*)::int into v_participants
    from public.round_participants rp
    join public.users u on u.id = rp.user_id
   where rp.round_id = p_round_id and u.status = 'active' and u.role = 'member';

  v_price := greatest(v_round.price, 1);
  v_per := greatest(coalesce(v_round.boxes_per_participant, 1), 1);
  v_base := greatest(coalesce(v_round.base_participant_count, v_per), 1);
  v_total_auto := greatest(coalesce(v_round.total_auto_boxes, v_per * greatest(v_base, v_participants)), 1);
  v_max := coalesce(v_round.max_boxes_per_player, 2147483647);
  v_method := coalesce(v_round.box_numbering_method, 'sequential');
  v_sequential := v_method <> 'random';

  v_capacity := case
    when v_participants >= coalesce(v_round.min_participants, 0)
      then v_per * v_participants
    else 0
  end;
  v_capacity := greatest(v_capacity, coalesce(v_round.capacity, 0));

  if v_participants > 0 then
    v_quota := least(v_per, floor(v_total_auto::numeric / v_participants)::int, v_max);
  else
    v_quota := 0;
  end if;
  if v_quota is null or v_quota < 0 then
    v_quota := 0;
  end if;

  update public.rounds set capacity = v_capacity where id = p_round_id;

  if v_quota > 0 then
    for v_row in
      select rp.user_id
        from public.round_participants rp
        join public.users u on u.id = rp.user_id
       where rp.round_id = p_round_id and u.status = 'active' and u.role = 'member'
       order by rp.created_at asc, rp.id asc
    loop
      select balance into v_balance
        from public.users
       where id = v_row.user_id
         for update;
      if found then
        v_existing := null;
        select id into v_existing
          from public.transactions
         where user_id = v_row.user_id
           and request_id = 'auto:' || p_round_id || ':' || v_row.user_id
         limit 1;

        if v_existing is null then
          v_take := least(v_quota, floor(v_balance::numeric / v_price)::int);
          if v_take > 0 then
            v_cells := null;
            if v_sequential then
              select array_agg(g order by g) into v_cells
                from generate_series(1, v_capacity) g
               where g >= v_next and g < v_next + v_take
                 and not exists (
                   select 1
                     from public.tickets t
                     cross join lateral unnest(case when cardinality(t.cells) > 0 then t.cells else array[t.cell] end) as c
                    where t.round_id = p_round_id and c = g
                 )
               limit v_take;
              v_next := v_next + v_take;
            else
              select array_agg(g order by g) into v_cells
                from (
                  select g
                    from generate_series(1, v_capacity) g
                   where not exists (
                     select 1
                       from public.tickets t
                       cross join lateral unnest(case when cardinality(t.cells) > 0 then t.cells else array[t.cell] end) as c
                      where t.round_id = p_round_id and c = g
                   )
                   order by random()
                   limit v_take
                ) picked;
            end if;

            v_take := coalesce(cardinality(v_cells), 0);
            if v_take > 0 then
              v_cost := v_take * v_price;
              v_balance := v_balance - v_cost;

              update public.users set balance = v_balance where id = v_row.user_id;

              insert into public.tickets (round_id, user_id, cell, cells, price)
              values (p_round_id, v_row.user_id, null, v_cells, v_cost);

              insert into public.transactions (user_id, type, amount, balance_after, round_id, cell, cells, request_id, note)
              values (
                v_row.user_id,
                'purchase',
                -v_cost,
                v_balance,
                p_round_id,
                null,
                v_cells,
                'auto:' || p_round_id || ':' || v_row.user_id,
                format('El #%s otomatik kutu dağıtımı (%s kare)', p_round_id, v_take)
              );

              v_total := v_total + v_take;
              v_users := v_users + 1;
            end if;
          end if;
        end if;
      end if;
    end loop;
  end if;

  update public.rounds
     set sold_count = sold_count + v_total,
         boxes_distributed_at = now()
   where id = p_round_id;

  return jsonb_build_object(
    'ok', true,
    'participants', v_participants,
    'quota', v_quota,
    'boxes', v_total,
    'users', v_users,
    'capacity', v_capacity,
    'method', v_method
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 8) Yetkiler: RPC'ler yalnizca sunucu tarafi (service_role / tablo sahibi)
-- ---------------------------------------------------------------------------
revoke all on function public.buy_boxes(integer, integer, integer[], integer, text) from public, anon, authenticated;
grant execute on function public.buy_boxes(integer, integer, integer[], integer, text) to service_role;

revoke all on function public.distribute_auto_boxes(integer) from public, anon, authenticated;
grant execute on function public.distribute_auto_boxes(integer) to service_role;

revoke all on sequence public.tickets_version_seq from anon, authenticated;
grant usage, select on sequence public.tickets_version_seq to service_role;
