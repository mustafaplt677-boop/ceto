-- ============================================================================
-- Uye sohbeti: hedefli mesajlar, favoriler, gruplar ve aktiflik takibi.
-- 20261224000011 migration'ini da kapsayacak sekilde idempotenttir.
-- Mevcut verileri silmez veya degistirmez.
-- ============================================================================

create table if not exists public.chat_groups (
  id serial primary key,
  owner_id integer not null references public.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 40),
  created_at timestamptz not null default now()
);
create index if not exists chat_groups_owner_idx on public.chat_groups (owner_id);

create table if not exists public.chat_messages (
  id serial primary key,
  user_id integer not null references public.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 300),
  audience text not null default 'all',
  group_id integer references public.chat_groups(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.chat_messages add column if not exists audience text not null default 'all';
alter table public.chat_messages add column if not exists group_id integer references public.chat_groups(id) on delete cascade;
create index if not exists chat_messages_created_idx on public.chat_messages (id);
create index if not exists chat_messages_group_idx on public.chat_messages (group_id);

create table if not exists public.chat_message_recipients (
  message_id integer not null references public.chat_messages(id) on delete cascade,
  user_id integer not null references public.users(id) on delete cascade,
  primary key (message_id, user_id)
);
create index if not exists chat_message_recipients_user_idx on public.chat_message_recipients (user_id);

create table if not exists public.chat_group_members (
  group_id integer not null references public.chat_groups(id) on delete cascade,
  user_id integer not null references public.users(id) on delete cascade,
  primary key (group_id, user_id)
);
create index if not exists chat_group_members_user_idx on public.chat_group_members (user_id);

create table if not exists public.chat_favorites (
  user_id integer not null references public.users(id) on delete cascade,
  favorite_user_id integer not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, favorite_user_id),
  check (user_id <> favorite_user_id)
);

create table if not exists public.chat_presence (
  user_id integer primary key references public.users(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);
create index if not exists chat_presence_last_seen_idx on public.chat_presence (last_seen_at);

alter table public.chat_groups enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_message_recipients enable row level security;
alter table public.chat_group_members enable row level security;
alter table public.chat_favorites enable row level security;
alter table public.chat_presence enable row level security;

revoke all on table
  public.chat_groups,
  public.chat_messages,
  public.chat_message_recipients,
  public.chat_group_members,
  public.chat_favorites,
  public.chat_presence
from anon, authenticated;

revoke all on sequence
  public.chat_groups_id_seq,
  public.chat_messages_id_seq
from anon, authenticated;

grant all on table
  public.chat_groups,
  public.chat_messages,
  public.chat_message_recipients,
  public.chat_group_members,
  public.chat_favorites,
  public.chat_presence
to service_role;

grant usage, select on sequence
  public.chat_groups_id_seq,
  public.chat_messages_id_seq
to service_role;
