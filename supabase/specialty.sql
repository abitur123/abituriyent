-- =========================================================================
-- Abituriyent — «İxtisas seçimi» sxemi (DİM keçid balları + dövlət sifarişi)
-- -------------------------------------------------------------------------
-- Supabase → SQL Editor-də BİR DƏFƏ işə salın (schema.sql-dən sonra).
-- Data `scripts/import-dim-pdf.js` ilə 4 DİM PDF-dən parse olunub bu cədvəllərə
-- idxal edilir (script SQL INSERT-ləri də yaradır). Cədvəllər `abtr` schema-sında,
-- RLS aktiv, policy yox → yalnız backend (service_role) oxuyur/yazır.
-- =========================================================================

create schema if not exists abtr;

-- ---------------- specialty_cutoffs: universitet × ixtisas (6 rəqəmli kod) ----------------
-- Mənbə: «İxtisaslar üzrə müsabiqə nəticəsində alınmış uyğun keçid balları».
create table if not exists abtr.specialty_cutoffs (
  id                         text        primary key,            -- group '-' code (və ya uuid)
  year                       int         not null default 2026,
  group_code                 text        not null,               -- 'I'..'IV'
  section                    text        not null default 'az',  -- 'az' | 'ru'
  university_name            text        not null,
  specialty_code             text        not null,               -- 6 rəqəm
  specialty_name             text        not null,
  education_form             text        not null default 'Ə',   -- 'Ə' (əyani) | 'Q' (qiyabi)
  aptitude                   boolean     not null default false, -- koddan əvvəl '*' = qabiliyyət imtahanı
  cutoff_score               numeric,                            -- ümumi keçid balı (null ola bilər)
  state_funded_cutoff_score  numeric,                            -- mötərizədəki d.s. balı (null ola bilər)
  sf_status                  text        not null default 'ok',  -- 'ok' | 'dash' | 'paidOnly'
  constraint specialty_cutoffs_uq unique (year, specialty_code)
);
create index if not exists specialty_cutoffs_group_idx on abtr.specialty_cutoffs (group_code);
create index if not exists specialty_cutoffs_code_idx  on abtr.specialty_cutoffs (specialty_code);
create index if not exists specialty_cutoffs_sf_idx    on abtr.specialty_cutoffs (sf_status);

-- ---------------- specialty_state_stats: ixtisas (7 rəqəmli şifr) üzrə cəm ----------------
-- Mənbə: «Dövlət sifarişi əsasında qəbul olan abituriyentlərin … paylanması».
create table if not exists abtr.specialty_state_stats (
  id                       text        primary key,
  year                     int         not null default 2026,
  group_code               text        not null,
  specialty_cipher         text        not null,                 -- 7 rəqəm
  specialty_name           text        not null,
  plan_seats               int         not null default 0,
  enrolled_count           int         not null default 0,
  fill_rate_percentage     numeric(6,2) not null default 0,
  university_distribution  text        not null default '',      -- "<Universitet> (N); …"
  constraint specialty_state_stats_uq unique (year, specialty_cipher)
);
create index if not exists specialty_state_stats_group_idx on abtr.specialty_state_stats (group_code);

-- ---------------- student_specialty_targets: tələbənin hədəfləri ----------------
create table if not exists abtr.student_specialty_targets (
  student_id text        not null,
  cutoff_id  text        not null,
  created_at timestamptz not null default now(),
  primary key (student_id, cutoff_id)
);
create index if not exists student_specialty_targets_sid_idx on abtr.student_specialty_targets (student_id);

-- ---------------- cutoffs ↔ stats əlaqəsi (əsas ad üzrə) ----------------
-- Əsas ad: ixtisas adı kiçik hərflə, «(tədris … dilində)», «(təhsil …)»,
-- «(… filialı)» çıxarılmış və boşluqlar sıxılmış. Hesablamanı importer/tətbiq
-- edir; burada axtarış üçün köməkçi indeks saxlanıla bilər (ixtiyari).

-- =========================================================================
-- TƏHLÜKƏSİZLİK — backend-only (schema.sql ilə eyni qayda)
-- =========================================================================
alter table abtr.specialty_cutoffs          enable row level security;
alter table abtr.specialty_state_stats      enable row level security;
alter table abtr.student_specialty_targets  enable row level security;

grant all privileges on all tables in schema abtr to service_role;
alter default privileges in schema abtr grant all privileges on tables to service_role;

notify pgrst, 'reload schema';
