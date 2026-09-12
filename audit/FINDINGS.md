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

## AÇIQ — qərar gözləyir: landing səhifəsində SAXTA liderlik cədvəli

**Status:** Kod DƏYİŞDİRİLMƏYİB (12.09.2026). Qərar sizindir.

`Landing Page.dc.html`-də `LB` massivi — **on uydurma tələbə adı və balı**:
Aysel Məmmədova 98, Elvin Həsənov 96, Nigar Əliyeva 94, Rəşad İbrahimov 92,
Leyla Quliyeva 90, Tural Əhmədov 89, Səbinə Mustafayeva 88, Kamran Rzayev 87,
Günel Həsənova 86, Əli Məmmədov 85.

İlk beşi ictimai səhifədə «liderlik cədvəli» kimi hər ziyarətçiyə göstərilir
(`leaderboard`, sətir ~827, şablon sətir 446). Bu, mövcud olmayan
istifadəçilərlə qurulmuş **saxta sosial sübutdur**.

**Niyə avtomatik real datadan qurula BİLMƏZ.** Giriş etməmiş ziyarətçi üçün
server `abtr_results`-u ümumiyyətlə göndərmir (`results.snapshotFor(null)`
boş massiv qaytarır) — yəni landing-də real nəticə yoxdur. Üstəlik real
tələbə adlarını və ballarını ictimai səhifədə dərc etmək **məxfilik
məsələsidir**: bunun üçün həmin tələbələrin razılığı lazımdır.

**Mümkün variantlar:**
1. Bölməni tamamilə çıxarmaq (ən təmizi — saxta məlumat qalmır).
2. Adları maskalamaq (məs. «A. M.») və serverdə yalnız qonaqlar üçün
   nəzərdə tutulmuş, razılıq verilmiş yığcam siyahı hazırlamaq.
3. Adların yerinə anonim statistika göstərmək («ən yüksək bal 685»).
4. Olduğu kimi saxlamaq — bu halda ən azı «nümunə məlumat» qeydi lazımdır.

## KİÇİK — şablon yer tutucuları 404 sorğusu doğurur

Panel açılanda brauzer `<use href="{{ nav.iconHref }}">` kimi hələ bağlanmamış
şablon yer tutucularını ünvan kimi qəbul edib sorğu göndərir: Admin panelində
bir yüklənmədə **51 ədəd 404**. İkonlar sonra düzgün görünür, yəni funksional
pozuntu yoxdur — sadəcə lüzumsuz şəbəkə yükü və konsol səs-küyü.
Düzəlişi şablon markup-una toxunmağı tələb edir (dizayn dondurulub), ona görə
qeyd kimi saxlanılır.
