-- Member display nickname (rumuz) and bay/bayan avatar choice.
-- Data-preserving and idempotent: safe to run on the existing production database.
alter table public.users add column if not exists nickname text;
alter table public.users add column if not exists avatar text not null default 'bay';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.users'::regclass and conname = 'users_avatar_check'
  ) then
    alter table public.users
      add constraint users_avatar_check check (avatar in ('bay', 'bayan'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.users'::regclass and conname = 'users_nickname_check'
  ) then
    alter table public.users
      add constraint users_nickname_check
      check (nickname is null or char_length(btrim(nickname)) between 2 and 24);
  end if;
end
$$;
