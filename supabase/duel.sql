-- =========================================================================
-- Abituriyent — 1v1 Duello sxemi (Mərhələ 3c / miqyas üçün)
-- -------------------------------------------------------------------------
-- Supabase → SQL Editor-də bu faylı BİR DƏFƏ işə salın (schema.sql-dən SONRA).
--
-- HAL-HAZIRKI VƏZİYYƏT: duel məntiqi serverdə KV açarlarında işləyir
--   (abtr_state: abtr_duelProfiles / abtr_duelMatches / abtr_duelQueue /
--    abtr_duelLive / abtr_duelRooms) — yəni FEATURE BU CƏDVƏLLƏR OLMADAN DA
--   tam işləyir (polling ilə). Bu cədvəllər İKİ hal üçündür:
--     1) Tipli saxlama + liderlik view (miqyas/analitika),
--     2) Mərhələ 3c — Supabase Realtime (polling → push).
--
-- REALTIME (Mərhələ 3c) — TÖVSİYƏ: Postgres Changes DEYİL, **Broadcast**.
--   Səbəb: tətbiqin ÖZ auth-u var (Supabase Auth deyil). Postgres Changes +
--   RLS Supabase Auth JWT tələb edir. Broadcast isə yalnız anon açarla socket
--   açır; backend (service_role) matç irəlilədikcə `duel-<matchId>` kanalına
--   mesaj göndərir, client abunə olub dərhal yenilənir. RLS/JWT lazım deyil.
--   → Bu halda aşağıdakı cədvəllər MƏCBURİ deyil; onları yalnız tipli saxlama
--     istəsəniz yaradın. Broadcast üçün yalnız anon açarı client-ə açmaq
--     (və /api/duel/config endpoint-i) kifayətdir.
--
-- Bütün cədvəllər `abtr` schema-sında, RLS AÇIQ, policy YOX → anon/publishable
-- açar oxuya bilmir; yalnız backend (service_role) müraciət edir.
-- =========================================================================

create schema if not exists abtr;

-- ---------------- duel_profiles: oyunçu XP/statistikası ----------------
create table if not exists abtr.duel_profiles (
  student_id  text        primary key,
  xp          int         not null default 0,
  wins        int         not null default 0,
  losses      int         not null default 0,
  draws       int         not null default 0,
  win_streak  int         not null default 0,
  best_streak int         not null default 0,
  updated_at  timestamptz not null default now()
);

-- ---------------- duel_rooms: dost otağı (kod/dəvət) ----------------
create table if not exists abtr.duel_rooms (
  id          text        primary key default gen_random_uuid()::text,
  code        text        not null unique,          -- ABT-XXXX
  host_id     text        not null,
  kind        text        not null default 'subjects',  -- 'subjects' | 'group'
  group_code  text        not null default '',
  subjects    text[]      not null default '{}',
  per_subject int         not null default 5,
  seconds     int         not null default 30,
  status      text        not null default 'waiting',   -- waiting|playing|closed|expired
  match_id    text,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
create index if not exists duel_rooms_code_idx   on abtr.duel_rooms (code);
create index if not exists duel_rooms_status_idx on abtr.duel_rooms (status);
create index if not exists duel_rooms_host_idx   on abtr.duel_rooms (host_id);

-- ---------------- duel_matches: matçlar (nəticə + statistika) ----------------
create table if not exists abtr.duel_matches (
  id          text        primary key default gen_random_uuid()::text,
  mode        text        not null default 'quick',     -- quick|custom
  room_id     text,
  p1_id       text        not null,
  p2_id       text        not null,
  settings    jsonb       not null default '{}'::jsonb,  -- {kind,group,subjects,perSubject,seconds,mode}
  question_ids text[]     not null default '{}',         -- sualların barmaq izləri (düzgün cavab serverdə)
  status      text        not null default 'countdown',  -- countdown|playing|finished|abandoned
  started_at  timestamptz,
  finished_at timestamptz,
  winner_id   text,
  p1_score    int         not null default 0,
  p2_score    int         not null default 0,
  p1_xp       int         not null default 0,
  p2_xp       int         not null default 0,
  p1_stats    jsonb,                                     -- {correct,avgMs,bestStreak,fast}
  p2_stats    jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists duel_matches_p1_idx       on abtr.duel_matches (p1_id);
create index if not exists duel_matches_p2_idx       on abtr.duel_matches (p2_id);
create index if not exists duel_matches_status_idx   on abtr.duel_matches (status);
create index if not exists duel_matches_finished_idx on abtr.duel_matches (finished_at);

-- ---------------- duel_answers: hər suala cavab (server vaxtı ilə) ----------------
create table if not exists abtr.duel_answers (
  match_id     text    not null,
  player_id    text    not null,
  q_index      int     not null,
  option_index int,                          -- null = cavabsız
  ms           int     not null default 0,   -- sual göndərilən andan (server)
  correct      boolean not null default false,
  points       int     not null default 0,
  primary key (match_id, player_id, q_index)
);
create index if not exists duel_answers_match_idx on abtr.duel_answers (match_id);

-- ---------------- duel_queue: matchmaking növbəsi ----------------
create table if not exists abtr.duel_queue (
  student_id  text        primary key,
  key         text        not null,          -- kind+qrup/fənlər+sual+san
  level       int         not null default 1,
  settings    jsonb       not null default '{}'::jsonb,
  enqueued_at timestamptz not null default now()
);
create index if not exists duel_queue_key_idx on abtr.duel_queue (key);

-- ---------------- Liderlik view: dövr üzrə XP matçlardan ----------------
-- Qrup filtri tətbiq tərəfində (hesabın qrupu ilə). `all` dövr üçün cəmi.
create or replace view abtr.duel_leaderboard as
select
  pid                                           as student_id,
  coalesce(sum(xp), 0)                          as xp,
  count(*) filter (where result = 'win')        as wins,
  count(*) filter (where result <> 'win')       as losses,
  max(finished_at)                              as last_at
from (
  select p1_id as pid, p1_xp as xp, finished_at,
         case when winner_id = p1_id then 'win'
              when winner_id is null then 'draw' else 'lose' end as result
  from abtr.duel_matches where status = 'finished'
  union all
  select p2_id as pid, p2_xp as xp, finished_at,
         case when winner_id = p2_id then 'win'
              when winner_id is null then 'draw' else 'lose' end as result
  from abtr.duel_matches where status = 'finished'
) t
group by pid;

-- =========================================================================
-- TƏHLÜKƏSİZLİK — backend-only (schema.sql ilə eyni qayda)
-- RLS aktiv, policy YOX → anon/publishable heç nə oxuya bilmir.
-- service_role RLS-i bypass edir (backend işləyir).
-- =========================================================================
alter table abtr.duel_profiles enable row level security;
alter table abtr.duel_rooms    enable row level security;
alter table abtr.duel_matches  enable row level security;
alter table abtr.duel_answers  enable row level security;
alter table abtr.duel_queue    enable row level security;

grant all privileges on all tables in schema abtr to service_role;
alter default privileges in schema abtr grant all privileges on tables to service_role;

notify pgrst, 'reload schema';

-- =========================================================================
-- MƏRHƏLƏ 3c — REALTIME (Broadcast) üçün sonrakı addımlar (kod + dashboard):
--   1) Dashboard → Project Settings → API → `anon` (publishable) açarını götürün.
--      Bu açar brauzerə getməsi TƏHLÜKƏSİZDİR (service_role DEYİL).
--   2) Serverə /api/duel/config endpoint-i: { url: SUPABASE_URL, anonKey }.
--   3) Client @supabase/supabase-js ilə `duel-<matchId>` broadcast kanalına
--      abunə olur; polling əvəzinə push gələndə match/state-i yeniləyir
--      (fallback olaraq polling qalır — Realtime düşsə belə işləsin).
--   4) Backend _advance/_finish-də dəyişiklik olanda kanala broadcast göndərir
--      (Realtime REST: POST /realtime/v1/api/broadcast, service_role ilə).
--   Qeyd: Postgres Changes + RLS Supabase Auth tələb etdiyi üçün İSTİFADƏ
--   OLUNMUR; Broadcast tətbiqin öz auth-u ilə uyğundur.
-- =========================================================================
