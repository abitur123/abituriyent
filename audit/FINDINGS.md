# Audit — tapıntılar

| # | Sahə | Ciddilik | Problem | Fayl:sətir | Status |
|---|------|----------|---------|-----------|--------|
| 1 | Server / hesablar | YÜKSƏK | `putAccount()` hər çağırışda müstəqil async upsert başladır (`track(sb.upsertAccount(acc))`), sıra zəmanəti yoxdur. Eyni hesabı ard-arda iki dəfə yeniləyəndə köhnə yazı sonuncu düşə və yeni vəziyyəti UDA bilər. | server/store.js:237-243 | AÇIQ |
| 2 | İmtahan / nəticə | YÜKSƏK | Qeydin `date` sahəsi client-dən gəlir və birbaşa Postgres `timestamptz`-ə yazılırdı. Yararsız tarix (pozuq qeyd, səhv saat) bütün INSERT-i rədd edir → **imtahan nəticəsi İTİR**, istifadəçi isə 500 görür. | server/results.js:61, server/server.js:638 | DÜZƏLDİLDİ |
| 3 | Təhlükəsizlik / auth | **KRİTİK** | `/api/auth/register` rolu client-dən qəbul edirdi: `{"role":"admin"}` göndərən istənilən şəxs ADMIN hesabı yaradırdı. `verify.js` isə adminə e-poçt təsdiqini tamamilə keçirdi → təsdiqsiz tam platforma nəzarəti. Canlı bazada təkrarlandı. | server/auth.js:122, server/verify.js:81 | DÜZƏLDİLDİ |
| 4 | İmtahan / bal | **KRİTİK** | `verifyRecord()` client-in `tc` sayğaclarını hədsiz qəbul edirdi: `tc:{math:{c:9999,k:9999,w:9999}}` → **dim = 257550** (dimMax 400). Tələbə öz balını istənilən rəqəmə qaldıra, liderlik və reytinqi saxtalaşdıra bilirdi. Canlı bazada təkrarlandı. | server/scoring.js:131-160 | DÜZƏLDİLDİ |
| 5 | Server / yazı | **KRİTİK** | `route()` API budağında promise qaytarmırdı, ona görə `handler`-dəki `await route(...)` heç nə gözləmirdi və `done()` (flushWrites/ledger/subs/pushChanges) sorğu HƏLƏ icradaykən işləyirdi. `settle()` çağırmayan endpointlərin, ən əsası `POST /api/state`-in yazıları Vercel-də itirdi. | server/server.js:1336 | DÜZƏLDİLDİ |

## HƏLL OLUNDU — DİM qrupları I(Rİ) və III(TC) əlavə edildi (12.09.2026)

**Status:** DÜZƏLDİLDİ. Altı variantın hamısı qeydiyyatda və üç paneldədir.
**Qalan sual:** dimMax — aşağıdakı «350 vs 400» bəndinə baxın.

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

## AÇIQ — qərar gözləyir: I(Rİ) və III(TC) üçün maksimal bal 350-dir, panel 400 göstərir

**Status:** Kod DƏYİŞDİRİLMƏYİB. Qərar sizindir (DİM qaydası dondurulub).

Dondurulmuş çəkilərin **cəmi qrupa görə fərqlidir**:

| Qrup | Çəkilər | Cəm | Maksimal bal |
|---|---|---|---|
| I (RK) | 1.5 + 1.5 + 1 | 4.0 | **400** |
| I (Rİ) | 1.5 + 1 + 1 | 3.5 | **350** |
| II | 1.5 + 1.5 + 1 | 4.0 | **400** |
| III (DT) | 1.5 + 1.5 + 1 | 4.0 | **400** |
| III (TC) | 1.5 + 1 + 1 | 3.5 | **350** |
| IV | 1.5 + 1.5 + 1 | 4.0 | **400** |

Canlı yoxlama: I(Rİ) tələbəsi bütün sualları düz cavablandırdı →
`dim: 350`, `dimMax: 400`.

**Problem.** Tələbə **tam bal yığsa da** panelində «350 / 400» görür, yəni
50 bal itirdiyini düşünür. Faiz hesablamaları, universitet hədəfi kartı və
liderlik cədvəli də bu iki qrup üçün süni şəkildə aşağı çıxır.

**Ziddiyyət mənbədədir.** CLAUDE.md həm «Stage II maks 400, cəmi 700»
deyir, həm də I(Rİ) çəkilərini 1.5/1/1 (cəm 3.5 → 350) kimi sadalayır.
İkisi eyni anda doğru ola bilməz.

**İki yol:**
1. **dimMax-ı qrupa görə hesablamaq** — `sum(mainW) × 100`. Onda I(Rİ)
   tələbəsi «350 / 350» görür, faizlər düzgün olur. Düstur dəyişmir,
   yalnız tavan dondurulmuş çəkilərdən çıxarılır.
2. **Çəkiləri dəyişmək** — əgər DİM-də bu qrupların da tavanı 400-dürsə,
   deməli çəkilər 1.5/1.5/1 olmalıdır. Bu, DONDURULMUŞ qaydaya toxunur,
   ona görə yalnız sizin təsdiqinizlə.

Hansının doğru olduğunu DİM sənədi ilə təsdiqləmək lazımdır.
