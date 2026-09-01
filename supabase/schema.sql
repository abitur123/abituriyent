-- =========================================================================
-- Abituriyent — Supabase sxemi
-- -------------------------------------------------------------------------
-- Supabase → SQL Editor-də bu faylı bütöv işə salın (bir dəfə).
-- Sonra Settings → API bölməsindən URL və service_role açarını götürün.
-- =========================================================================

-- ---------------- state (açar-dəyər) ----------------
-- Frontend AbtrDB.getItem() nə gözləyirsə, dəyər elə həmin STRING-dir.
-- scope: 'global' (hamı üçün ortaq) və ya istifadəçi id-si (şəxsi data)
create table if not exists abtr_state (
  scope      text        not null,
  key        text        not null,
  value      text,
  updated_at timestamptz not null default now(),
  primary key (scope, key)
);

create index if not exists abtr_state_scope_idx on abtr_state (scope);

-- ---------------- hesablar ----------------
create table if not exists abtr_accounts (
  id           text primary key,
  email        text        not null unique,
  role         text        not null default 'student',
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
  created_at   timestamptz not null default now()
);

create index if not exists abtr_accounts_role_idx on abtr_accounts (role);
create index if not exists abtr_accounts_tcode_idx on abtr_accounts (teacher_code);

-- ---------------- sessiyalar ----------------
create table if not exists abtr_sessions (
  token      text        primary key,
  uid        text        not null,
  exp        bigint      not null,
  created_at timestamptz not null default now()
);

create index if not exists abtr_sessions_exp_idx on abtr_sessions (exp);
create index if not exists abtr_sessions_uid_idx on abtr_sessions (uid);

-- =========================================================================
-- TƏHLÜKƏSİZLİK
-- -------------------------------------------------------------------------
-- Bu cədvəllərə YALNIZ backend (service_role açarı ilə) müraciət edir.
-- RLS aktivdir və HEÇ BİR policy yoxdur → anon/public açar heç nə oxuya bilmir.
-- service_role açarı RLS-i bypass edir, ona görə backend işləyir.
-- ⚠ service_role açarını HEÇ VAXT brauzerə/frontend-ə qoymayın.
-- =========================================================================
alter table abtr_state    enable row level security;
alter table abtr_accounts enable row level security;
alter table abtr_sessions enable row level security;

-- Köhnə sessiyaları təmizləmək üçün köməkçi
create or replace function abtr_prune_sessions() returns integer as $$
declare n integer;
begin
  delete from abtr_sessions where exp < (extract(epoch from now()) * 1000);
  get diagnostics n = row_count;
  return n;
end;
$$ language plpgsql;

-- =========================================================================
-- STORAGE (şəkil/audio yükləmələri)
-- -------------------------------------------------------------------------
-- Supabase → Storage → New bucket:
--     ad: abtr-uploads      Public: BƏLİ (şəkillər <img src> ilə göstərilir)
-- Və ya aşağıdakı sətri işə salın:
-- =========================================================================
insert into storage.buckets (id, name, public)
values ('abtr-uploads', 'abtr-uploads', true)
on conflict (id) do nothing;
