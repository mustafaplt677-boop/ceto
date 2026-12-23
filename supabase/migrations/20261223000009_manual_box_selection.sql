-- Wolt Tombala - Manuel/rastgele kutu secimi
-- 1) Oyun akisi artik otomatik kutu dagitmaz; bos kareler oyuncularin tiklama veya
--    "Rastgele al" secimiyle alinir.
-- 2) buy_boxes RPC'sindeki "bosta kutu secimi kapali" engeli kaldirilir; secim her zaman acik.
-- 3) Eski istemciler distribute_auto_boxes cagirsa bile kutu dagitmaz / bakiye dusmez.
-- Veri silinmez; mevcut ticket ve bakiyelere dokunulmaz.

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

  perform pg_advisory_xact_lock(982451653, p_round_id);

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

-- Otomatik kutu dagitimi kalici olarak devre disi: eski istemci cagirsa bile kutu/bakiye islemi yapmaz.
create or replace function public.distribute_auto_boxes(p_round_id integer) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_participants integer;
  v_capacity integer;
begin
  select count(*)::int into v_participants
    from public.round_participants rp
    join public.users u on u.id = rp.user_id
   where rp.round_id = p_round_id and u.status = 'active' and u.role = 'member';
  select greatest(coalesce(capacity, 0), case when boxes_per_participant is not null and v_participants >= coalesce(min_participants, 0) then boxes_per_participant * v_participants else 0 end)
    into v_capacity
    from public.rounds where id = p_round_id;
  return jsonb_build_object(
    'ok', true,
    'disabled', true,
    'participants', v_participants,
    'quota', 0,
    'boxes', 0,
    'users', 0,
    'capacity', coalesce(v_capacity, 0),
    'method', 'manual'
  );
end;
$$;

revoke all on function public.buy_boxes(integer, integer, integer[], integer, text) from public, anon, authenticated;
grant execute on function public.buy_boxes(integer, integer, integer[], integer, text) to service_role;

revoke all on function public.distribute_auto_boxes(integer) from public, anon, authenticated;
grant execute on function public.distribute_auto_boxes(integer) to service_role;
