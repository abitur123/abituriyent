-- =========================================================================
-- SXEM MÖHKƏMLƏNDİRMƏSİ — final auditin tapıntıları
-- -------------------------------------------------------------------------
-- Bu fayl MÖVCUD bazaya əlavə olunur (schema.sql-i əvəz etmir).
-- Hamısı `if not exists` / `do $$ ... $$` ilə TƏKRAR İCRA OLUNA BİLƏN
-- şəkildə yazılıb: ikinci dəfə işlətmək zərərsizdir.
--
-- Supabase → SQL Editor → bu faylı yapışdırın → Run.
--
-- DİQQƏT: heç bir sətir SİLİNMİR. Yalnız məhdudiyyət və indeks əlavə olunur.
-- Əgər hansısa CONSTRAINT mövcud məlumata görə qurula bilmirsə, skript
-- onu ATLAYIR və bildiriş verir — icra dayanmır.
-- =========================================================================

-- ---------------------------------------------------------------------
-- 1. MÜƏLLİM KODU UNİKAL OLMALIDIR
-- ---------------------------------------------------------------------
-- makeTeacherCode() unikallığı YALNIZ yaddaşdakı hesab siyahısına görə
-- yoxlayır. Çox nüsxəli (serverless) mühitdə eyni anda qeydiyyatdan keçən
-- iki müəllim eyni kodu ala bilər; sonra /api/teacher/join kodu
-- Array.find ilə tapır və TƏSADÜFİ müəllimə bağlayır.
-- Boş kod («») tələbələrdə var, ona görə yalnız boş OLMAYAN kodlar üzrə.
do $$
begin
  if exists (
    select teacher_code from abtr.abtr_accounts
    where coalesce(teacher_code, '') <> ''
    group by teacher_code having count(*) > 1
  ) then
    raise notice 'ATLANDI: təkrarlanan müəllim kodu var — əvvəlcə təmizləyin';
  else
    create unique index if not exists abtr_accounts_tcode_uniq
      on abtr.abtr_accounts (teacher_code)
      where coalesce(teacher_code, '') <> '';
    raise notice 'OK: müəllim kodu unikal indeksi quruldu';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 2. KOMİSSİYA DUBLİKATININ QARŞISI
-- ---------------------------------------------------------------------
-- Komissiya idempotentliyi JS-də `paymentId`-ə görə yoxlanılır, amma
-- yalnız YADDAŞA ÇƏKİLMİŞ (limitli) siyahı üzrə. Limitdən kənarda qalan
-- ödəniş üçün komissiya İKİNCİ dəfə yarana bilər.
-- payload->>'paymentId' ifadəsi üzrə şərti unikal indeks bunu bazada
-- bağlayır.
-- `payload` sütunu TEXT tipindədir (jsonb deyil) — `->>` birbaşa işləmir,
-- əvvəl `::jsonb` çevrilməsi lazımdır. Əvvəlki versiya burada
-- «operator does not exist: text ->> unknown» xətası ilə dayanırdı.
-- Hansısa sətirdə JSON pozuqdursa, çevirmə xəta verər — blok onu tutur
-- və addımı ATLAYIR (skript dayanmır).
do $$
begin
  if exists (
    select 1 from abtr.abtr_ledger
    where kind = 'comm' and coalesce(payload::jsonb->>'paymentId', '') <> ''
    group by payload::jsonb->>'paymentId' having count(*) > 1
  ) then
    raise notice 'ATLANDI: təkrarlanan komissiya var — əvvəlcə təmizləyin';
  else
    create unique index if not exists abtr_ledger_comm_payment_uniq
      on abtr.abtr_ledger (((payload::jsonb)->>'paymentId'))
      where kind = 'comm' and coalesce((payload::jsonb)->>'paymentId', '') <> '';
    raise notice 'OK: komissiya dublikat qoruması quruldu';
  end if;
exception when others then
  raise notice 'ATLANDI: komissiya qoruması qurulmadı — %', sqlerrm;
end $$;

-- ---------------------------------------------------------------------
-- 3. ROL VƏ STATUS ÜÇÜN CHECK
-- ---------------------------------------------------------------------
-- Rol/status sahələri sərbəst mətndir: səhv yazılmış dəyər təmiz yazılır,
-- sonra isə bütün `role=eq.` sorğularından səssizcə düşür.
do $$
begin
  if exists (select 1 from abtr.abtr_accounts
             where role not in ('student', 'teacher', 'admin')) then
    raise notice 'ATLANDI: tanınmayan rol var';
  elsif not exists (select 1 from pg_constraint where conname = 'abtr_accounts_role_chk') then
    alter table abtr.abtr_accounts
      add constraint abtr_accounts_role_chk
      check (role in ('student', 'teacher', 'admin'));
    raise notice 'OK: rol yoxlaması quruldu';
  end if;
end $$;

do $$
begin
  if exists (select 1 from abtr.abtr_ledger
             where kind not in ('pay', 'comm', 'audit', 'payout')) then
    raise notice 'ATLANDI: tanınmayan maliyyə növü var';
  elsif not exists (select 1 from pg_constraint where conname = 'abtr_ledger_kind_chk') then
    alter table abtr.abtr_ledger
      add constraint abtr_ledger_kind_chk
      check (kind in ('pay', 'comm', 'audit', 'payout'));
    raise notice 'OK: maliyyə növü yoxlaması quruldu';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 4. YETİM SƏTİRLƏRİN TƏMİZLƏNMƏSİ ÜÇÜN GÖRÜNÜŞ
-- ---------------------------------------------------------------------
-- Xarici açar (FK) QƏSDƏN əlavə edilmir: `abtr_state.scope` həm 'global',
-- həm istifadəçi id-si ola bilir, `abtr_results.user_email` isə silinmiş
-- hesabın tarixçəsini saxlamaq üçün lazım ola bilər. Onun əvəzinə yetim
-- sətirləri GÖRMƏK üçün görünüş verilir — silmə qərarı sizindir.
create or replace view abtr.abtr_orphans as
  select 'result'  as nov, r.id::text as id, r.user_email as sahib
    from abtr.abtr_results r
    left join abtr.abtr_accounts a on lower(a.email) = lower(r.user_email)
   where a.id is null
  union all
  select 'sub', s.email, s.email
    from abtr.abtr_subs s
    left join abtr.abtr_accounts a on lower(a.email) = lower(s.email)
   where a.id is null
  union all
  select 'ledger', l.id, l.user_email
    from abtr.abtr_ledger l
    left join abtr.abtr_accounts a on lower(a.email) = lower(l.user_email)
   where l.user_email is not null and l.user_email <> '' and a.id is null
  union all
  select 'session', s.token, s.uid
    from abtr.abtr_sessions s
    left join abtr.abtr_accounts a on a.id = s.uid
   where a.id is null;

-- İstifadə:  select nov, count(*) from abtr.abtr_orphans group by nov;

-- ---------------------------------------------------------------------
-- 5. LAZIMSIZ İNDEKSLƏR (yalnız QEYD — silinmir)
-- ---------------------------------------------------------------------
-- Bu indekslər heç bir sorğu tərəfindən işlədilmir, çünki hesab axtarışı
-- tam cədvəl oxuyub JS-də süzülür:
--   abtr_accounts_role_idx, abtr_accounts_vhash_idx, abtr_accounts_rhash_idx,
--   abtr_subs_status_idx, abtr_state_scope_idx (PK onsuz da scope ilə başlayır)
-- Yazı xərci var, oxu faydası yoxdur. Silmək qərarı sizindir:
--   drop index if exists abtr.abtr_accounts_role_idx;
--   ...
