-- ============================================================================
-- Wolt Tombala - Kurpiyer Asistan ayarlari (22.12.2026)
-- ============================================================================
-- Amac: Back Office > Ayarlar ekranindan kurpiyer asistanin sesli anlatimini
-- kapatmak (assistant_voice) ve asistani oyun ekraninda tamamen gizlemek
-- (assistant_hidden) icin iki boolean ayar ekler.
--
-- Idempotent: mevcut veriyi SILMEZ; kolon yoksa ekler.
-- ============================================================================

alter table public.settings add column if not exists assistant_voice boolean not null default true;
alter table public.settings add column if not exists assistant_hidden boolean not null default false;
