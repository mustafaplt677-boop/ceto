-- ============================================================================
-- Uye sohbeti: giris yapmis uyelerin birbirleriyle yazismasi.
-- Idempotent; mevcut verileri silmez veya degistirmez.
-- ============================================================================

create table if not exists public.chat_messages (
  id serial primary key,
  user_id integer not null references public.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 300),
  created_at timestamptz not null default now()
);

create index if not exists chat_messages_created_idx on public.chat_messages (id);

alter table public.chat_messages enable row level security;

revoke all on table public.chat_messages from anon, authenticated;
revoke all on sequence public.chat_messages_id_seq from anon, authenticated;

grant all on table public.chat_messages to service_role;
grant usage, select on sequence public.chat_messages_id_seq to service_role;
