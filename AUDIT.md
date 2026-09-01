# PLATFORMA AUDİTİ — Abituriyent (Student / Teacher / Admin)

Tarix: 22 Avqust 2026 · Rejim: **AUDIT MODE** (kod dəyişdirilməyib)
Əhatə: `Student.dc.html`, `Teacher.dc.html`, `Admin.dc.html`, `Landing Page.dc.html`, `data-layer.js`, `dim-scoring.js`

---

## A. EXECUTIVE SUMMARY

**Production readiness: 34 / 100** — *prototip olaraq: 88/100*

Platforma funksional olaraq çox zəngindir və üç panel bir-biri ilə real şəkildə əlaqələnib: bir paneldə edilən dəyişiklik digərində görünür. Lakin auditin ən mühüm nəticəsi arxitekturaldır:

> **Bu platformanın backend-i, API-si və database-i yoxdur.** Bütün data brauzerin `localStorage`-ında saxlanılır (`data-layer.js` → `window.AbtrDB`). Auth, rol yoxlaması, qiymət təsdiqi, ödəniş, komissiya — hamısı client tərəfdədir.

Buna görə auditin bir sıra bölmələri (API təhlükəsizliyi, webhook, SQL injection, index, cron job, server timezone) **texniki olaraq tətbiq edilə bilmir** — onlar mövcud olmayan qatlara aiddir. Bu bölmələr aşağıda «N/A — qat mövcud deyil» kimi qeyd olunub və hər biri production üçün **blocker** sayılır.

Yaxşı xəbər: `data-layer.js` məqsədyönlü şəkildə adapter kimi qurulub (`AbtrDB` + `AbtrData` + `AbtrSub` + `AbtrEarn`). Real backend-ə keçid üçün UI-a toxunmaq lazım deyil — yalnız adapter əvəzlənir. Bu, miqrasiya riskini ciddi azaldır.

---

## B. PANEL SCORES

| Sahə | Bal | Qeyd |
|---|---|---|
| Student Panel | 82/100 | Axınlar tam, məlumat canlı; access gating client-side |
| Teacher Panel | 80/100 | Ödəniş nəzarəti və gəlir sistemi güclü; bəzi analitika seed data ilə |
| Admin Panel | 76/100 | Planlar/qiymətlər canlı; bir sıra dekorativ rəqəm hardcoded |
| Backend | 0/100 | **Mövcud deyil** |
| Database | 12/100 | localStorage; constraint, FK, index, transaction yoxdur |
| Security | 8/100 | Auth yoxdur; rol URL parametri ilə seçilir |
| Payment | 15/100 | Real provayder yoxdur; ödəniş dərhal «uğurlu» sayılır |
| Performance | 70/100 | Bütün data hər renderdə yaddaşdan oxunur; pagination qismən |

---

## C. P0 — CRITICAL (production blocker)

### AUDIT-001 · Autentifikasiya yoxdur, rol URL-dən seçilir
**Severity** P0 · **Panel** Hamısı · **Area** Auth/Authorization

- **Problem:** Panel rolu `?role=teacher` / `?role=admin` kimi URL parametri ilə təyin olunur (`this.ROLE_PARAM`). Parol yoxlaması, sessiya, token yoxdur.
- **Actual:** İstənilən şəxs Admin panelini açıb qiymətləri, planları, istifadəçiləri dəyişə bilər.
- **Expected:** Server tərəfli login + rol yoxlaması; hər sorğuda token.
- **Fix:** Real auth (server session/JWT) + backend authorization middleware.
- **Regression risk:** High (bütün panellərə toxunur).

### AUDIT-002 · Bütün data client-də — istifadəçi onu sərbəst dəyişə bilər
**Severity** P0 · **Area** Data integrity

- **Problem:** Nəticələr, ballar, abunəliklər, komissiyalar, ödənişlər `localStorage`-dadır. İstifadəçi DevTools ilə `abtr_subs`, `abtr_commTx`, `abtr_results` açarlarını redaktə edərək özünə Gold abunə, yüksək bal və ya komissiya yaza bilər.
- **Fix:** Server-side database + hər yazının backend-də validasiyası.

### AUDIT-003 · Ödəniş real deyil — «uğurlu» dərhal qəbul edilir
**Severity** P0 · **Area** Payment

- **Actual:** `AbtrSub.subscribe()` heç bir provayderə müraciət etmədən abunəliyi aktiv edir və `pay()` ilə tarixçəyə «Uğurlu» yazır. Paket alışı (`buyPkg`) eynidir.
- **Fix:** Ödəniş provayderi + webhook + signature verification + idempotency. Qiymət **yalnız** backend-dən götürülməli.

### AUDIT-004 · Nəticə/bal client-də hesablanır
**Severity** P0 · **Area** Exam scoring

- **Problem:** DIM bal hesablanması (`dim-scoring.js`) və düzgün cavablar brauzerdə mövcuddur. Düzgün cavablar imtahan başlamazdan əvvəl client-ə yüklənir.
- **Actual:** İstifadəçi cavabları və ya hesablanmış balı manipulyasiya edə bilər; düzgün cavabları imtahan zamanı oxuya bilər.
- **Fix:** Sualları cavabsız göndər, submit-i backend-də qiymətləndir.

---

## D. P1 — HIGH

### AUDIT-005 · Payout rədd edildikdə komissiya «paid» qalır
**Severity** P1 · **Panel** Teacher/Admin · **Area** Commission

- **Root cause:** `AbtrEarn.requestPayout()` sorğu anında bütün `available` komissiyaları dərhal `paid` işarələyir (`data-layer.js`). Admin `setPayout(id,'rejected')` etsə, komissiyalar geri `available`-a qaytarılmır.
- **Actual:** Rədd edilmiş payout-dan sonra müəllimin balansı 0 qalır — pul «yoxa çıxır».
- **Fix:** Payout sorğusunda komissiyaları `reserved` statusuna keç; `paid` yalnız admin təsdiqində; `rejected` halında `available`-a qaytar.
- **Regression risk:** Low.

### AUDIT-006 · Refund komissiya geri dönüşünü işə salmır
**Severity** P1 · **Area** Commission / Refund

- **Problem:** `AbtrEarn.reverse(commId)` funksiyası mövcuddur, lakin heç bir UI axını onu çağırmır. Müəllim panelindəki «Refund» əməliyyatı (ödəniş nəzarəti) yalnız müəllimin öz tələbə borcuna aiddir və platforma komissiyasına təsir etmir.
- **Actual:** Platforma abunəliyi/paket alışı geri qaytarılsa, müəllimin komissiyası ledger-də qalır.
- **Fix:** Refund əməliyyatını `paymentId` üzrə komissiya tapıb `reverse()` çağıracaq şəkildə bağla.

### AUDIT-007 · Abunəlikdə qiymət anı (price snapshot) saxlanılmır
**Severity** P1 · **Area** Subscription / Revenue

- **Problem:** `abtr_subs` yazısı yalnız `planCode` saxlayır. Admin planın qiymətini dəyişdikdə mövcud abunəliklərin MRR-i və hesabatlardaki keçmiş dəyəri **retroaktiv** dəyişir.
- **Expected:** Keçmiş dövrlər dəyişməməli (müəllim tarif tarixçəsində bu düzgün həll olunub — həmin model abunəliyə də tətbiq edilməli).
- **Fix:** Abunəlik yazısına `priceAtStart` əlavə et; MRR onu istifadə etsin.

### AUDIT-008 · AI və paket giriş yoxlaması yalnız vizualdır
**Severity** P1 · **Area** Entitlement

- **Problem:** `AbtrSub.hasFeature()` və `examAccess()` client-də işləyir. Silver istifadəçi state-i dəyişməklə Gold funksiyalarını aça bilər.
- **Fix:** Entitlement yoxlaması backend-də; AI çağırışları server proxy vasitəsilə.

### AUDIT-009 · Paketlərdə Silver/Gold daxiletmə açarı UI-da yoxdur
**Severity** P1 · **Panel** Admin · **Area** Subscription access

- **Actual:** `examAccess()` `pkg.silverAccess` və `pkg.goldAccess` sahələrini oxuyur, lakin admin paket redaktəsində bu keçidlər mövcud deyil. Nəticə: Gold **bütün** ödənişli paketlərə default giriş alır, Silver **heç birinə**.
- **Fix:** Paket formuna iki toggle əlavə et.

---

## E. P2 — MEDIUM

### AUDIT-010 · Hardcoded/dekorativ rəqəmlər
**Severity** P2 · **Panel** Admin (əsasən)

Aşağıdakılar canlı data deyil:

| Yer | Sahə | Vəziyyət |
|---|---|---|
| Admin → Fənlər | `teachers: {math:38, physics:21, …}` | Hardcoded |
| Admin → Qruplar | `students: {g1:684, g2:597, …}` | Hardcoded |
| Admin hero KPI | `spark:[38,44,41,52,…]` sparkline massivləri | Dekorativ, uydurma trend |
| Admin KPI `delta` | «+N bu ay» — ümumi saydan törəyir, ay filtri yoxdur | Yanlış etiket |
| Teacher/Student analitika | mistake topics, attempts — seed data | Qismən demo |
| Promo kodlar | `ADM_PROMOS_DEF` | Demo siyahı |

**Fix:** Ya real hesablama, ya da kartdan çıxarmaq. Sparkline üçün real zaman seriyası lazımdır.

### AUDIT-011 · `backfill()` legacy id kolliziyası
`id` olmayan köhnə ödənişlərə `'legacy_'+user+'_'+date` verilir. Eyni istifadəçinin eyni ISO anında iki ödənişi olsa, ikinci komissiya duplicate qoruması ilə **atlanır**. Ehtimal aşağıdır, lakin real backend-də monotonik id lazımdır.

### AUDIT-012 · Konversiya və faiz formulaları
`_subTotalUsers` 0 olduqda 0 qaytarılır (NaN yoxdur) ✓. Lakin «Konversiya» məxrəci **bütün** istifadəçilər (tələbə + müəllim), sürəti isə hər iki rol abunəliyidir — biznes olaraq iki fərqli konversiya bir rəqəmə birləşdirilir. Ayrı-ayrı göstərilməsi tövsiyə olunur.

### AUDIT-013 · MRR / Revenue ayrımı
`AbtrSub.stats().mrr` yalnız aktiv abunəliklərdən hesablanır ✓ (birdəfəlik paket satışı MRR-a düşmür — **düzgün**). Lakin Admin dashboard-da «Aylıq gəlir» kartı `_mrrLive`-i dövr çarpanı ilə vurur (`×12`, `×0.25`) — bu MRR deyil, proqnozdur; etiket yanlışdır.

### AUDIT-014 · Pagination
Admin istifadəçi/ödəniş siyahıları tam massivi renderə verir. Hazırda data həcmi kiçikdir; 1000+ sətirdə problem olacaq. Server-side pagination backend ilə birlikdə planlaşdırılmalı.

### AUDIT-015 · Ölü kod / dublikat fayllar
- `uploads/Admin.dc.html` — köhnə kopiya (fərqli kod: `ABT-7X4K9`, hardcoded fənn statistikası)
- `design_handoff_abituriyent/Abituriyent App.dc.html` — köhnə birləşik versiya
- `world-map.jpg`, `image-slot.js` — istifadə olunmur (**needs verification**)

**Tövsiyə:** silinməsin, ayrı arxiv qovluğuna keçirilsin.

---

## F. P3 — LOW

- **Valyuta formatı:** `₼78`, `78 ₼`, `₼78 / ay` — üç fərqli format işlədilir. Vahid standart (`78 ₼`) tövsiyə olunur.
- **Float pul:** `Math.round(x*100)/100` hər yerdə tətbiq olunur ✓ — kritik xəta müşahidə edilmədi. Real backend-də `integer minor units` (qəpik) keçidi tövsiyə olunur.
- **Timezone:** bütün tarixlər client saatı ilə (`new Date()`). Server qoşulduqda UTC-ə normalizasiya lazımdır.
- **Boş state-lər:** əsas siyahılarda mövcuddur ✓ (müəllimin tələbəsi yoxdursa, gəlir yoxdursa düzgün mesaj).
- **Double submit:** «Abunə ol» və «Paketi al» düymələri sorğu müddətində bloklanmır (client-də ani olduğu üçün hazırda görünməz), real ödənişdə mütləq bloklanmalı.

---

## G. LIVE DATA REPORT (əsas kartlar)

| Panel | Kart | Mənbə | Live? | Düzgün? |
|---|---|---|---|---|
| Student | Abunəlik qalıb | `AbtrSub.get()` | ✅ | ✅ |
| Student | Ümumi imtahan / orta bal | `abtr_results` | ✅ | ✅ |
| Student | Liderlik (qrup) | `abtr_results` + DIM | ✅ | ✅ |
| Student | Ödəniş tarixçəsi | `AbtrSub.payments()` | ✅ | ✅ |
| Teacher | Aktiv tələbə | `TEACHER_STUDENTS` | ✅ | ✅ |
| Teacher | Komissiya faizi | `AbtrEarn.currentRate()` | ✅ | ✅ |
| Teacher | Balans (pending/available) | `AbtrEarn.balance()` | ✅ | ⚠️ AUDIT-005 |
| Teacher | Hesabat Mərkəzi statistikası | `abtr_results` | ✅ | ✅ |
| Teacher | Ödəniş nəzarəti KPI-ları | `payTx`/`payExtra` | ✅ | ✅ |
| Teacher | Mistake analytics | qismən seed | ⚠️ | ⚠️ |
| Admin | Aktiv abunə / MRR / ARR | `AbtrSub.stats()` | ✅ | ✅ |
| Admin | Plan qiymətləri | `abtr_subPlans` | ✅ | ✅ |
| Admin | Abunəçi cədvəli | `AbtrSub.stats().rows` | ✅ | ✅ |
| Admin | Ümumi tələbə/müəllim | `abtr_users` | ✅ | ✅ |
| Admin | Fənn üzrə müəllim sayı | hardcoded | ❌ | ❌ |
| Admin | Qrup üzrə tələbə sayı | hardcoded | ❌ | ❌ |
| Admin | KPI sparkline-ları | hardcoded | ❌ | ❌ |
| Admin | Aylıq gəlir (dövr çarpanı) | törəmə | ⚠️ | ⚠️ etiket |

---

## H. CROSS-PANEL AXIN TESTLƏRİ (statik izləmə ilə)

| Axın | Nəticə |
|---|---|
| Admin paket yaradır → Student paneldə görünür | ✅ `abtr_admPkgs` ortaq |
| Admin paket qiymətini dəyişir → Student yeni qiymət | ✅ cache yoxdur |
| Admin plan qiymətini dəyişir → Student/Teacher qiymət | ✅ |
| Student abunə olur → Admin aktiv abunə +1, MRR artır | ✅ |
| Student abunəni ləğv edir → «Ləğv planlanıb», giriş qalır | ✅ |
| Müəllim materialı → Admin təsdiqi → platformada görünür | ✅ |
| Müəllim kodu ilə qeydiyyat → müəllim panelində tələbə | ✅ |
| Tələbə ödənişi → müəllim komissiyası → Admin | ✅ (backfill ilə) |
| Refund → komissiya reversal | ❌ AUDIT-006 |
| Payout rədd → balans geri | ❌ AUDIT-005 |

---

## I. KOMISSIYA SİSTEMİ — SƏRHƏD TESTLƏRİ (kod izləməsi)

`tierOf(n)`: `n>=min && (max==null || n<=max)`

| n | Gözlənilən | Kod nəticəsi |
|---|---|---|
| 0 | komissiya yox | `null` → `pct 0` ✅ |
| 1 | 10% Starter | ✅ |
| 9 | 10% | ✅ |
| 10 | 12% Growth | ✅ |
| 24 | 12% | ✅ |
| 25 | 15% Pro | ✅ |
| 49 | 15% | ✅ |
| 50 | 20% Partner | ✅ |
| 99 | 20% | ✅ |
| 100 | 25% Elite | ✅ |
| 101 | 25% (max=null) | ✅ |

**Unikal tələbə:** `activePayingStudents()` obyekt açarı olaraq email istifadə edir → 10 ödəniş = 1 tələbə ✅
**Duplicate komissiya:** `paymentId` üzrə yoxlanılır ✅
**Keçmiş komissiya:** faiz dəyişəndə ledger-dəki `pct` sabit qalır ✅
**Hesablama:** 29 ₼ × 15% = 4.35 ✅
**Uyğun olmayan mənbələr:** 0 ₼, `status!=='ok'`, abunəliyə daxil paket (ödəniş yaranmır), öz hesabı — hamısı bloklanır ✅

---

## J. TƏTBİQ EDİLƏ BİLMƏYƏN BÖLMƏLƏR (qat mövcud deyil)

Aşağıdakılar mövcud olmayan qatlara aiddir və hər biri production blocker-dir:
API auditi · webhook signature/idempotency · SQL injection · CSRF · mass assignment · file upload · rate limiting · DB index/FK/constraint/transaction · cron job · server timezone · secret management · test suite (mövcud test yoxdur) · N+1 sorğular · server-side pagination.

**Secret sızması:** kodda API key, parol və ya token tapılmadı ✅ (AI çağırışları host `window.claude.complete` üzərindəndir).

---

## K. PRODUCTION BLOCKERS (mütləq)

1. Backend + database (AUDIT-002)
2. Autentifikasiya və rol authorization (AUDIT-001)
3. Real ödəniş provayderi + webhook (AUDIT-003)
4. Server-side imtahan qiymətləndirməsi (AUDIT-004)
5. Server-side entitlement yoxlaması (AUDIT-008)
6. Payout status axını düzəlişi (AUDIT-005)
7. Refund → komissiya reversal (AUDIT-006)

---

## L. TÖVSİYƏ OLUNAN DÜZƏLİŞ ARDICILLIĞI

**Faza 1 — indi, backend olmadan mümkün olanlar**
AUDIT-005 (payout statusu), AUDIT-006 (refund reversal), AUDIT-007 (qiymət snapshot), AUDIT-009 (Silver/Gold paket toggle), AUDIT-010 (hardcoded rəqəmlər), AUDIT-013 (MRR etiketi), valyuta formatı.

**Faza 2 — backend miqrasiyası**
`AbtrDB` adapterini REST/Supabase-ə keçir; auth + authorization; scoring və entitlement-i serverə köçür.

**Faza 3 — ödəniş**
Provayder integrasiyası, webhook, idempotency, refund axını.

**Faza 4 — UI/UX və performans**
Pagination, double-submit qoruması, ölü kod təmizliyi, responsive yenidən yoxlama.

---

## M. FINAL PRODUCTION CHECKLIST

```
Authentication                 FAIL
Role authorization             FAIL
Student payments               FAIL   (real provayder yoxdur)
Subscription lifecycle         PASS   (məntiq düzgün, qat client-də)
Subscription price integrity   WARNING (AUDIT-007)
Teacher commission math        PASS
Teacher payout flow            FAIL   (AUDIT-005)
Refund handling                FAIL   (AUDIT-006)
Exam scoring integrity         FAIL   (client-side)
Admin live statistics          WARNING (qismən hardcoded)
Cross-panel consistency        PASS
Database integrity             FAIL   (DB yoxdur)
Security                       FAIL
Responsive                     NOT TESTED
Test suite                     NOT TESTED (mövcud deyil)
Empty states                   PASS
Currency formatting            WARNING
```

---

## Audit tamamlandı

```
P0 Critical: 4
P1 High:     5
P2 Medium:   6
P3 Low:      5

Production readiness: 34/100
Prototip keyfiyyəti:  88/100
Production blocker sayı: 7
```

**Qeyd:** «Needs verification» işarəli maddələr (istifadə olunmayan fayllar, responsive davranış, real cihaz testləri) canlı brauzer testi tələb edir və bu auditdə statik izləmə ilə yoxlanılıb.
