-- =========================================================================
-- Abituriyent — Supabase sxemi
-- -------------------------------------------------------------------------
-- Supabase → SQL Editor-də bu faylı bütöv işə salın (bir dəfə).
--
-- VACİB: cədvəllər `public` DEYİL, ayrıca `abtr` schema-sında yaradılır.
-- Səbəb: `public` schema-sı Data API ilə açılsa, orada RLS-siz cədvəllər
-- varsa hamısı ictimai olur. `abtr` yeganə açıq schema olduqda:
--   • yalnız bizim 3 cədvəl REST üzərindən görünür
--   • `public`-dəki digər cədvəllər tamamilə bağlı qalır
--   • `abtr` defolt schema olduğu üçün kodda dəyişiklik lazım deyil
-- =========================================================================

create schema if not exists abtr;

-- ---------------- state (açar-dəyər) ----------------
-- Frontend AbtrDB.getItem() nə gözləyirsə, dəyər elə həmin STRING-dir.
-- scope: 'global' (hamı üçün ortaq) və ya istifadəçi id-si (şəxsi data)
create table if not exists abtr.abtr_state (
  scope      text        not null,
  key        text        not null,
  value      text,
  updated_at timestamptz not null default now(),
  primary key (scope, key)
);

create index if not exists abtr_state_scope_idx on abtr.abtr_state (scope);

-- ---------------- hesablar ----------------
create table if not exists abtr.abtr_accounts (
  id           text primary key,
  email        text        not null unique,
  role         text        not null default 'student',
  requested_role text      not null default '',   -- müəllimlik istəyi (admin təsdiqinə qədər)
  name         text        not null default '',
  first_name   text        not null default '',
  last_name    text        not null default '',
  phone        text        not null default '',
  grp          text        not null default '',   -- "group" SQL açar sözüdür
  gender       text        not null default 'm',
  subject      text        not null default '',
  school       text        not null default '',
  grade        text        not null default '',
  teacher_code text        not null default '',
  status       text        not null default 'active',
  salt         text        not null,
  hash         text        not null,
  created_at   timestamptz not null default now(),
  -- e-poçt təsdiqi (token AÇIQ saxlanılmır, yalnız sha256 hash-i)
  email_verified boolean     not null default false,
  verify_hash    text,
  verify_exp     bigint,
  verified_at    timestamptz,
  -- parol bərpası (token hash-lənmiş, 1 saat, birdəfəlik)
  reset_hash     text,
  reset_exp      bigint
);

create index if not exists abtr_accounts_role_idx on abtr.abtr_accounts (role);
create index if not exists abtr_accounts_tcode_idx on abtr.abtr_accounts (teacher_code);
create index if not exists abtr_accounts_vhash_idx on abtr.abtr_accounts (verify_hash);

-- Mövcud bazaya sütunları əlavə et (təkrar işə salınsa zərərsizdir)
-- requested_role: müəllimlik istəyi Supabase-ə yazılmırdı → təsdiqdən sonra
-- da hesab tələbə qalırdı. Bu sütun olmadan canlıda müəllim rolu verilmir.
alter table abtr.abtr_accounts add column if not exists requested_role text not null default '';
alter table abtr.abtr_accounts add column if not exists email_verified boolean not null default false;
alter table abtr.abtr_accounts add column if not exists verify_hash text;
alter table abtr.abtr_accounts add column if not exists verify_exp bigint;
alter table abtr.abtr_accounts add column if not exists verified_at timestamptz;
alter table abtr.abtr_accounts add column if not exists reset_hash text;
alter table abtr.abtr_accounts add column if not exists reset_exp bigint;
create index if not exists abtr_accounts_rhash_idx on abtr.abtr_accounts (reset_hash);

-- ---------------- imtahan nəticələri ----------------
-- ƏVVƏL bütün nəticələr abtr_state-də TƏK bir sətrin içində JSON massivi
-- kimi saxlanılırdı və son 2000 yazı ilə kəsilirdi (qlobal limit!). Hər
-- sorğu həmin massivi bütövlükdə çəkirdi, eyni anda imtahan bitirən iki
-- tələbədən biri isə itirdi (oxu-dəyiş-yaz). İndi hər cəhd bir sətirdir.
create table if not exists abtr.abtr_results (
  id         text        primary key,
  user_email text        not null,
  sid        text        not null default '',
  date       timestamptz not null default now(),
  dim        double precision,
  dim_max    double precision,
  payload    text        not null,
  created_at timestamptz not null default now()
);

create index if not exists abtr_results_user_idx on abtr.abtr_results (user_email, date desc);
create index if not exists abtr_results_date_idx on abtr.abtr_results (date desc);

-- ---------------- abunəliklər ----------------
-- ƏVVƏL bütün abunəliklər tək açarın içində e-poçt ilə açarlanmış obyekt idi:
-- hər dəyişiklikdə bütövlükdə oxunub yazılırdı və paralel dəyişikliklər
-- bir-birini üzərinə yaza bilirdi.
create table if not exists abtr.abtr_subs (
  email      text        primary key,
  status     text        not null default '',
  plan_code  text        not null default '',
  period_end timestamptz,
  payload    text        not null,
  updated_at timestamptz not null default now()
);

create index if not exists abtr_subs_status_idx on abtr.abtr_subs (status);

-- ---------------- maliyyə jurnalı ----------------
-- ƏVVƏL ödənişlər (abtr_payTx) 1000, komissiyalar (abtr_commTx) və audit
-- (abtr_subAudit) 300 yazı ilə kəsilirdi — QLOBAL limit. 5000 abunəçi aylıq
-- ödəniş etsə maliyyə tarixçəsi günlərlə silinərdi. İndi hər yazı bir sətir.
create table if not exists abtr.abtr_ledger (
  id         text        primary key,
  kind       text        not null,           -- pay | comm | audit | payout
  user_email text        not null default '',
  date       timestamptz not null default now(),
  payload    text        not null,
  created_at timestamptz not null default now()
);

create index if not exists abtr_ledger_kind_idx on abtr.abtr_ledger (kind, date desc);
create index if not exists abtr_ledger_user_idx on abtr.abtr_ledger (kind, user_email, date desc);

-- ---------------- sessiyalar ----------------
create table if not exists abtr.abtr_sessions (
  token      text        primary key,
  uid        text        not null,
  exp        bigint      not null,
  created_at timestamptz not null default now()
);

create index if not exists abtr_sessions_exp_idx on abtr.abtr_sessions (exp);
create index if not exists abtr_sessions_uid_idx on abtr.abtr_sessions (uid);

-- =========================================================================
-- TƏHLÜKƏSİZLİK
-- -------------------------------------------------------------------------
-- Bu cədvəllərə YALNIZ backend (service_role / secret açarı ilə) müraciət edir.
-- RLS aktivdir və HEÇ BİR policy yoxdur → anon/publishable açar heç nə oxuya
-- bilmir. service_role RLS-i bypass edir, ona görə backend işləyir.
-- ⚠ service_role / secret açarını HEÇ VAXT brauzerə qoymayın.
-- =========================================================================
alter table abtr.abtr_state    enable row level security;
alter table abtr.abtr_accounts enable row level security;
alter table abtr.abtr_sessions enable row level security;
alter table abtr.abtr_results  enable row level security;
alter table abtr.abtr_ledger   enable row level security;
alter table abtr.abtr_subs     enable row level security;

-- PostgREST-in schema-nı görməsi üçün usage; cədvəl hüquqları yalnız service_role-a
grant usage on schema abtr to anon, authenticated, service_role;
grant all privileges on all tables in schema abtr to service_role;
alter default privileges in schema abtr grant all privileges on tables to service_role;

-- Sxem keşini yenilə
notify pgrst, 'reload schema';

-- =========================================================================
-- SONRA DASHBOARD-DA (bir dəfə):
--   1) Data API → Overview → "Enable Data API" AÇIN
--   2) Data API → Settings → Exposed schemas: YALNIZ `abtr`
--      (`public`-i siyahıdan ÇIXARIN — yoxsa oradakı bütün cədvəllər açılır)
--   3) Storage → New bucket: `abtr-uploads`, Public: BƏLİ
-- =========================================================================
insert into storage.buckets (id, name, public)
values ('abtr-uploads', 'abtr-uploads', true)
on conflict (id) do nothing;
