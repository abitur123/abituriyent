# Abituryent site recreation — design notes

Recreating Caspian653/Abituryent (repo ref: `replit-agent`) — an online university
entrance mock-exam platform (multilingual: AZ/EN/RU). Build as Design Component(s).

## Actual design tokens (from client/src/index.css — SOURCE OF TRUTH; the
## design_guidelines.md navy/cyan text is OUTDATED, the app uses a warm coral theme)

> REALLIQ (2026-10 mobil audit): aşağıdakı coral tokenlər HƏDƏFDİR, kodda tam
> tətbiq olunmayıb. Faktiki implementasiya — Landing: **Manrope + navy/mavi
> (#2563eb)**, default **light**; Student/Teacher/Admin: Poppins + **navy/cyan**
> (#22d3ee / #06b6d4 / #a855f7), Admin fon #313848. Coral hsl(9 75% 61%) heç bir
> panelin aktiv/CTA rənglərində yoxdur. Tema vahidləşdirilməsi (coral-a keçid və
> ya navy/cyan-ın rəsmiləşməsi) açıq iş kimi qalır.

Font: **Poppins** (Google Fonts), also Inter loaded. Radius: 0.8rem.

### Dark mode (DEFAULT)
- background: hsl(20 14% 4%)  (near-black warm)
- foreground: hsl(45 25% 91%)
- card: hsl(20 14% 8%),  card-border: hsl(220 36% 13%)
- primary (CTA/accent): hsl(9 75% 61%)  — warm coral/tomato
- primary-foreground: #fff
- secondary: hsl(30 15% 52%)
- muted: hsl(20 14% 15%), muted-foreground: hsl(45 15% 46%)
- border: hsl(20 14% 15%)

### Light mode
- background: hsl(0 0% 94%), foreground: hsl(0 0% 10%)
- card: hsl(0 0% 98.8%), primary: hsl(342 85% 52.5%) (pink/magenta)

### Charts: chart-1 #33a1e8(blue), chart-2 green, chart-3 amber, chart-4 green, chart-5 pink

Style: premium glassmorphism, backdrop-blur cards, soft layered shadows, rounded-xl,
subtle glow on interactive elements, Framer-Motion-style entrance animations.

## Repo structure of interest
- client/src/pages/  (15 files) — landing, exam, results/analytics, dashboards
- client/src/components/ (56 files)
- Many reference screenshots in attached_assets/*.png

## Current state (Aug 2026)
Four apps built & linked: Landing Page.dc.html (reg/login, AZ/RU, gender),
Student.dc.html, Teacher.dc.html, Admin.dc.html. Shared localStorage persistence.
Data layer: all storage access routed through data-layer.js (window.AbtrDB adapter
+ window.AbtrData async repositories), loaded via helmet script in every app.
Swapping backend (Supabase/Postgres/Firebase/REST) = replace the adapter only.
Done: admin exam-package pipeline (question bank → manual/AI question create →
package compose → publish to student app), teacher single-subject packages with
own bank, mistakes analytics with drill-down popups (teacher + student),
finance/reports with manual expenses + Excel export, subscriptions, exam runner
with package-driven question counts, exam exit-guard + resume after crash.

## Canonical demo users (Aug 2026 reset, seed v2 in data-layer.js)
Teacher: Məcid Bağırov (Kimya, muellim@abituriyent.az, code MCB-2481).
Student: Xəzər Bağırlı (abituriyent@abituriyent.az) — teacher's ONLY student.
All fake students/teachers/packages/demo-hw removed; admin users/finance derive
from these two. Teacher subject is single source of truth (ts.subject → TSUBJ_ID),
persisted, drives all subject-scoped dashboard cards (live from abtr_results
subjects{} slices). data-layer.js wipes old localStorage once via abtr_seed_v=2.

## TODO / remaining
- "View as Student/Teacher" from Admin: banner + read-only mode not fully wired.
- Demo data still seeds some analytics (mistake topics, attempts) — real backend needed.
- localStorage is demo-level; consider IndexedDB or API for production.

## DIM scoring (OFFICIAL — never change formulas; source: dim-scoring.js)
Stage I "Buraxılış" max 300: az (100/40)×(2w+c) c≤20,w≤10; math (100/32)×(2w+k+c) c≤13,k≤5,w≤7; eng (100/37)×(2w+c) c≤23,w≤7.
(Sept 2026: corrected to DİM official 5/2, 25/8, 100/37 — earlier transcription had 100/50, 100/25, c≤22 so a perfect paper scored 277.3.)
Stage II "Blok imtahanı" max 400: per subject 22 qapalı+5 kod+3 yazılı; NBq=(100/33)(Dq−Yq/4) min0 (Yq=wrong only); NBa=(100/33)(Dkod+2·Dyazılı); weights: I(RK) math1.5/phys1.5/chem1; I(Rİ) math1.5/inf1/phys1.5; II math1.5/geo1.5/hist1; III(DT) az1.5/hist1.5/lit1; III(TC) az1.5/geo1/hist1.5; IV bio1.5/chem1.5/phys1. Total max 700. Round 0.1.
Naming: tab1 = "Buraxılış imtahanı (300)", tab2 = "Blok imtahanı (400)". Question type labels (QAPALI/KOD/AÇIQ) are admin-backend only — never shown in the exam runner.


## Backend
Backend quruldu — detallar: `BACKEND.md`. `npm start` (port 5173), `npm test` (39 yoxlama).
İnteqrasiya nöqtəsi: `abtr-backend.js` (AbtrDB write-through cache) + `abtr-sync.js`.
Server yoxdursa avtomatik localStorage rejiminə düşür — UI dəyişmir.
Yerləşdirmə: `DEPLOY.md`. Konfiqurasiya: `.env.example`. Test: `npm test` (63 yoxlama).
Mobil: panellər (Student/Teacher/Admin) ARTIQ bloklanmır — tam responsiv mobil
örtükləri var (alt tab-nav + `data-m-*` markerləri, `@media (max-width:767px)`),
`server/responsive.test.js` təsbit edir. `abtr-desktop-only.js` = köhnə/istifadəsiz
kod (heç bir panel yükləmir). `abtr-fit-hint.js` yalnız 905–1300px (laptop) aralığına
aiddir. Landing mobildə açıqdır və AZ/RU keçidi var (`abtr-i18n-ru.js`).
Vercel + Supabase: `VERCEL.md`. Supabase sxemi: `supabase/schema.sql`. Yoxlama: `npm run check`.
