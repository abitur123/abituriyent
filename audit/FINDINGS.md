# Audit — tapıntılar

| # | Sahə | Ciddilik | Problem | Fayl:sətir | Status |
|---|------|----------|---------|-----------|--------|
| 1 | Server / hesablar | YÜKSƏK | `putAccount()` hər çağırışda müstəqil async upsert başladır (`track(sb.upsertAccount(acc))`), sıra zəmanəti yoxdur. Eyni hesabı ard-arda iki dəfə yeniləyəndə köhnə yazı sonuncu düşə və yeni vəziyyəti UDA bilər. | server/store.js:237-243 | AÇIQ |
| 2 | İmtahan / nəticə | YÜKSƏK | Qeydin `date` sahəsi client-dən gəlir və birbaşa Postgres `timestamptz`-ə yazılırdı. Yararsız tarix (pozuq qeyd, səhv saat) bütün INSERT-i rədd edir → **imtahan nəticəsi İTİR**, istifadəçi isə 500 görür. | server/results.js:61, server/server.js:638 | DÜZƏLDİLDİ |
| 3 | Təhlükəsizlik / auth | **KRİTİK** | `/api/auth/register` rolu client-dən qəbul edirdi: `{"role":"admin"}` göndərən istənilən şəxs ADMIN hesabı yaradırdı. `verify.js` isə adminə e-poçt təsdiqini tamamilə keçirdi → təsdiqsiz tam platforma nəzarəti. Canlı bazada təkrarlandı. | server/auth.js:122, server/verify.js:81 | DÜZƏLDİLDİ |
| 4 | İmtahan / bal | **KRİTİK** | `verifyRecord()` client-in `tc` sayğaclarını hədsiz qəbul edirdi: `tc:{math:{c:9999,k:9999,w:9999}}` → **dim = 257550** (dimMax 400). Tələbə öz balını istənilən rəqəmə qaldıra, liderlik və reytinqi saxtalaşdıra bilirdi. Canlı bazada təkrarlandı. | server/scoring.js:131-160 | DÜZƏLDİLDİ |
| 5 | Server / yazı | **KRİTİK** | `route()` API budağında promise qaytarmırdı, ona görə `handler`-dəki `await route(...)` heç nə gözləmirdi və `done()` (flushWrites/ledger/subs/pushChanges) sorğu HƏLƏ icradaykən işləyirdi. `settle()` çağırmayan endpointlərin, ən əsası `POST /api/state`-in yazıları Vercel-də itirdi. | server/server.js:1336 | DÜZƏLDİLDİ |

## AÇIQ — qərar gözləyir: DİM qrupları I(Rİ) və III(TC) yoxdur

**Status:** İSTİFADƏÇİ ARAŞDIRIR. Kod DƏYİŞDİRİLMƏYİB (12.09.2026).

**Nə var, nə yoxdur.**

| Mənbə | Qruplar |
|---|---|
| `dim-scoring.js` (kanonik) | 6: g1rk, **g1ri**, g2, g3dt, **g3tc**, g4 |
| `Admin.dc.html` (DIM_GROUPS) | 6 — hamısı var |
| `Student.dc.html` (EXAM_GROUPS) | 4: I, II, III, IV |
| `Teacher.dc.html` (EXAM_GROUPS) | 4: I, II, III, IV |
| `Landing Page.dc.html` (GROUPS) | 4: I, II, III, IV |

**Təsir.** DİM-də I qrupun iki variantı var: I(RK) riyaziyyat–fizika–kimya,
I(Rİ) riyaziyyat–informatika–fizika. Eyni şəkildə III(DT) az–tarix–ədəbiyyat
və III(TC) az–coğrafiya–tarix. Panellərdəki «Qrup I» yalnız RK-dır,
«Qrup III» yalnız DT-dir.

Nəticədə informatika istiqamətli abituriyent öz qrupunu seçə bilmir və
I(RK) kimi — heç oxumadığı fizika + kimya üzrə — qiymətləndirilir.
Coğrafiya istiqamətli (III TC) üçün eyni vəziyyət.

**Niyə özbaşına düzəldilmədi.** Bu sadə baq deyil, məhsul qərarıdır:
  • qeydiyyat səhifəsində qrup kartları 4-dən 6-ya çıxır (dizayn dəyişir);
  • mövcud hesabların `group` dəyəri ('I', 'III') iki mənalı olur —
    köçürmə qaydası lazımdır (kim RK, kim Rİ?);
  • paketlərin `group` sahəsi və imtahan qurma axını da təsirlənir.

**Düzəltmək lazım gələrsə, iş həcmi:** Landing GROUPS + Student/Teacher
EXAM_GROUPS + mövcud hesablar üçün birdəfəlik miqrasiya + paket seçicisi.
Ağırlığı (mainW) kanonik `dim-scoring.js`-dən götürülməlidir — orada
artıq düzgün yazılıb.
