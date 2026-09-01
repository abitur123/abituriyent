# Handoff: Abituriyent — Onlayn Qəbul İmtahanı Platforması

## Overview
Abituriyent — universitetə hazırlaşan abituriyentlər üçün onlayn sınaq-imtahan
platformasıdır (çoxdilli: AZ / EN / RU). İki əsas HTML dizayn faylı var:
- **Abituriyent Landing.dc.html** — marketinq/açılış səhifəsi.
- **Abituriyent App.dc.html** — admin/müəllim paneli: tələbələr, ödəniş izləmə,
  imtahan nəticələri / analitika, dashboard-lar.

Bu paketin məqsədi: bu dizaynları **real, işləyən tətbiqə** çevirmək — verilənlər
bazası, backend API, autentifikasiya və deploy ilə.

## About the Design Files
Bu paketdəki `.dc.html` faylları **HTML-də yaradılmış dizayn referanslarıdır** —
tətbiqin necə görünəcəyini və davranacağını göstərən prototiplər. Onlar birbaşa
production koduna kopyalanmaq üçün deyil.

Tapşırıq: bu HTML dizaynlarını hədəf mühitdə (tövsiyə: **React + Vite + TypeScript**,
backend üçün **Supabase**) yenidən qurmaq — mühitin öz pattern və kitabxanaları ilə.
Hazırda mühit yoxdursa, aşağıdakı tövsiyə edilən stek ilə qurulmalıdır.

> Qeyd: fayllar `.dc.html` ("Design Component") formatındadır — brauzerdə birbaşa açılan,
> inline-styled HTML prototiplərdir. Onları React komponentlərinə köçürərkən struktur,
> layout, rəng və mətn referans kimi istifadə edilməli, məntiq (state, hesablamalar)
> yenidən React-də yazılmalıdır.

## Fidelity
**Hi-fi (yüksək dəqiqlik).** Final rənglər, tipografiya, boşluqlar və interaksiyalar
təyin olunub. Developer UI-ı mövcud kitabxanalarla piksel-dəqiq yenidən qurmalıdır.

---

## Tövsiyə edilən texnologiya steki

| Qat | Seçim | Səbəb |
|-----|-------|-------|
| Frontend | React + Vite + TypeScript | .dc.html komponentlərini rahat köçürmək |
| Stil | Tailwind CSS (CSS dəyişənləri ilə) | Aşağıdakı design token-lar hazır HSL formatındadır |
| UI komponentlər | shadcn/ui (Radix əsaslı) | Modal, select, tab, dialog hazır gəlir |
| Backend + DB | **Supabase** (PostgreSQL + Auth + REST/Realtime) | Az kodla DB + autentifikasiya + API |
| Diaqramlar | Recharts | Analitika/gəlir qrafikləri üçün |
| Deploy | Vercel (frontend) + Supabase (backend) | |

---

## Screens / Views

### 1. Landing (Abituriyent Landing.dc.html)
- **Purpose:** Platformanı tanıtmaq, qeydiyyata/girişə yönləndirmək.
- **Layout:** Tam eninə hero, xüsusiyyət blokları, çoxdilli (AZ/EN/RU) keçid.
- **Components:** Naviqasiya, hero başlıq + CTA düymələri, xüsusiyyət kartları,
  footer. Rənglər aşağıdakı design token bölməsindən.

### 2. App — Dashboard
- **Purpose:** Ümumi göstəricilər (tələbə sayı, ödəniş vəziyyəti, nəticələr).
- **Layout:** Yuxarıda stat kartları grid-i (`repeat(auto-fit,minmax(240px,1fr))`,
  gap 18px), altında qrafiklər və siyahılar.
- **Components:** Stat kartları (rəqəm + etiket), gəlir/nəticə qrafikləri.

### 3. App — Ödəniş İzləmə (Payment Tracking) ⚠ ƏSAS MƏNTİQ
- **Purpose:** Hər tələbənin aylıq ödənişini izləmək, borc/gecikmə hesablamaq.
- **Vacib biznes qaydası (bu dizaynda düzəldilib, mütləq saxla):**
  - Hər tələbənin **qeydiyyat ayı** (`start`, 0=Yanvar … 11=Dekabr) var.
  - Aylıq haqq, borc və gecikmə hesablanması **qeydiyyat ayından** başlayır —
    ilin əvvəlindən (Yanvardan) YOX.
  - "Bu gün" cari real tarixdir; qeydiyyat ayından bu günə qədər bütün aralıq aylar
    ödəniş dövrü kimi hesablanır. Ödənilməyibsə → borc.
  - Yeni tələbə əlavə edəndə qeydiyyat ayı avtomatik cari aya təyin olunur.
  - Hər ay üçün: ödənilən gün + məbləğ (boşdursa tam ödəniş; məbləğ yazılıbsa qismən).
  - Göstəricilər: `outstanding` (borc), `totalPaid`, `thisMonthPaid`, `overdue`,
    `upcoming`, `daysLate`, `avgDelay`, `risk`, `statusKey`.
- **Layout:** Tələbə siyahısı/kartları, hər tələbədə status nişanı; əlavə/redaktə
  modalı (ad, soyad, qrup, aylıq haqq, ödəmə günü, valideyn, **qeydiyyat ayı** select,
  aylar üzrə ödəmə tarixləri).
- **Modal sahələri:** Qeydiyyat ayı select (yalnız cari aya qədər olan aylar seçilə bilər),
  ay-bə-ay ödəmə tarixi + məbləği.

### 4. App — İmtahan Nəticələri / Analitika
- **Purpose:** Tələbələrin sınaq nəticələri, fənn üzrə analitika.
- **Components:** Nəticə cədvəlləri, xal/faiz qrafikləri (Recharts), fənn breakdown.

> Dəqiq layout, mətn və komponentlər üçün `.dc.html` fayllarını brauzerdə aç və
> referans götür — bütün stillər inline-dır.

---

## Interactions & Behavior
- Dil keçidi (AZ/EN/RU) — bütün mətn tərcümə obyektindən gəlir.
- Tema keçidi: **dark (default)** və light.
- Ödəniş modalı: aç/bağla, sahələri redaktə, saxla; qeydiyyat ayı dəyişəndə
  ödəmə-ayları siyahısı yenilənir.
- Entrance animasiyaları (Framer-Motion tipli fade/slide).
- Kartlarda **3D qabarıq (raised) kölgə silinib** — düz, yastı görünüş. Yalnız
  düymə/nişan rəngli parıltıları və fokus halqaları saxlanılıb. Bunu qoru.

## State Management
- `students` / tələbələr, hər birində ödəniş konfiqurasiyası: `{ fee, day, parent,
  start (qeydiyyat ayı), paid: {ay→{date,amount}}, removed }`.
- `payExtra` — istifadəçinin əlavə/redaktə etdiyi tələbələr (seed data-nın üstünə).
- `PAY_TODAY` — cari tarix (real tarixə bağlı olmalıdır).
- Tema, dil state.
- **Backend-ə keçəndə:** demo seed (`PAY_SEED`) Supabase cədvəllərindən gələn data
  ilə əvəz olunur; dəyişikliklər DB-yə yazılır.

---

## Design Tokens (index.css — SOURCE OF TRUTH)

Font: **Poppins** (Google Fonts). Radius: `0.8rem`.

### Dark mode (DEFAULT)
```
--background:         hsl(20 14% 4%)     /* near-black warm */
--foreground:         hsl(45 25% 91%)
--card:               hsl(20 14% 8%)
--card-border:        hsl(220 36% 13%)
--primary:            hsl(9 75% 61%)     /* warm coral/tomato — CTA/accent */
--primary-foreground: #ffffff
--secondary:          hsl(30 15% 52%)
--muted:              hsl(20 14% 15%)
--muted-foreground:   hsl(45 15% 46%)
--border:             hsl(20 14% 15%)
```

### Light mode
```
--background: hsl(0 0% 94%)
--foreground: hsl(0 0% 10%)
--card:       hsl(0 0% 98.8%)
--primary:    hsl(342 85% 52.5%)   /* pink/magenta */
```

### Chart colors
```
chart-1 #33a1e8 (blue)
chart-2 green
chart-3 amber
chart-4 green
chart-5 pink
```

### Style dili
Premium, yastı (flat) kartlar, backdrop-blur, incə borderlər, rounded-xl (0.8rem),
Poppins tipografiya. 3D qabarıq kölgə YOX.

---

## Supabase — təklif olunan cədvəl strukturu

```sql
-- tələbələr
create table students (
  id uuid primary key default gen_random_uuid(),
  first_name text not null,
  last_name text not null,
  group_name text,            -- 'I' | 'II' | 'III' | 'IV'
  monthly_fee numeric,        -- aylıq haqq
  pay_day int,                -- ayın hansı günü ödəməli
  parent_contact text,
  start_month int,            -- qeydiyyat ayı 0..11 (ƏSAS: hesablama bundan başlayır)
  start_year int default 2026,
  created_at timestamptz default now()
);

-- ödənişlər (ay-bə-ay)
create table payments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid references students(id) on delete cascade,
  month int not null,         -- 0..11
  year int not null,
  paid_date date,             -- ödənilibsə tarix
  amount numeric,             -- null/boş = tam ödəniş
  created_at timestamptz default now(),
  unique (student_id, month, year)
);

-- imtahan nəticələri
create table exam_results (
  id uuid primary key default gen_random_uuid(),
  student_id uuid references students(id) on delete cascade,
  exam_date date,
  subject text,
  score numeric,
  max_score numeric,
  created_at timestamptz default now()
);

-- istifadəçilər: Supabase Auth (auth.users) + rol
create table profiles (
  id uuid primary key references auth.users(id),
  full_name text,
  role text default 'admin'   -- 'admin' | 'teacher'
);
```

Borc hesablaması (frontend, `payCompute` məntiqinin ekvivalenti): qeydiyyat ayından
cari aya qədər dövr yaradılır, hər dövr üçün `payments`-də uyğun sətir varmı yoxlanır;
yoxdursa və ya `amount < fee` → borc.

---

## İmplementasiya addımları (Claude Code-da)

1. `npm create vite@latest abituriyent -- --template react-ts` → Tailwind + shadcn/ui qur.
2. Supabase layihəsi yarat, yuxarıdakı SQL-i işlət, `.env`-ə URL + anon key əlavə et.
3. Design token-ları `index.css`-də CSS dəyişənləri kimi yerləşdir (yuxarıdakı HSL-lər).
4. `.dc.html` fayllarını brauzerdə açıb hər ekranı React komponenti kimi yenidən qur.
5. Ödəniş məntiqini (`payCompute`) TS funksiyası kimi yaz — qeydiyyat ayından hesablama
   qaydasını mütləq saxla.
6. Supabase Auth ilə giriş səhifəsi (admin/müəllim).
7. Seed demo data-nı Supabase sorğuları ilə əvəz et.
8. Vercel-ə deploy et.

## Assets
- `world-map.jpg` — landing/dashboard fon dekoru.
- `image-slot.js` — şəkil yer-tutucu web-komponenti (prototip üçün; production-da
  real şəkil komponenti ilə əvəz et).
- İkonlar: inline SVG (dizayn fayllarının içində).

## Files
- `Abituriyent Landing.dc.html` — landing dizaynı.
- `Abituriyent App.dc.html` — admin panel (dashboard, ödəniş, nəticələr).
- `support.js` — .dc.html runtime (yalnız prototipi brauzerdə açmaq üçün; köçürmür).
- `CLAUDE.md` — orijinal design qeydləri / token mənbəyi.
