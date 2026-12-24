-- Admin-only internal notes in live support threads.
-- Data-preserving and idempotent: safe to run on the existing production database.
alter table public.support_messages
  add column if not exists is_internal boolean not null default false;
