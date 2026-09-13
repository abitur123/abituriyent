# Abituriyent — YEKUN TAM AUDİT HESABATI

**Tarix:** 13 sentyabr 2026
**Əhatə:** bütün platforma — Landing, Tələbə, Müəllim, Admin panelləri + server + baza + deploy
**Mühit:** yerli izolyasiya edilmiş baza (hücum testləri) + canlı Supabase (yalnız oxu və QA hesabları)
**Geri qayıtma nöqtəsi:** `53fad8a`

---

## 1. İCMAL

### Vəziyyət: **İSTİFADƏYƏ HAZIR — ŞƏRTLƏRLƏ**

Platformanın təhlükəsizlik və məlumat bütövlüyü baxımından vəziyyəti bu audit
boyunca əhəmiyyətli dərəcədə yaxşılaşıb. Lakin **iki şərt** yerinə
yetirilməyincə platforma real istifadəyə buraxıla bilməz:

| # | Bloker | Kimdə |
|---|---|---|
| 1 | **E-poçt göndərilmir** — qeydiyyatdan keçən hər yeni istifadəçi təsdiq məktubunu ala bilmir və girişi həmişəlik bağlanır | Sizdə (domen + Resend) |
| 2 | **Domen işləmir** — `abituriyent.az` DNS-də mövcud deyil | Sizdə |

Bunlar kod xətası deyil, konfiqurasiya/infrastruktur məsələləridir, amma
onlarsız platforma **yeni istifadəçi qəbul edə bilmir**.

«100% təhlükəsizdir» demirəm və deyə bilmərəm. Deyə bildiyim: bu audit
boyunca **31 təsdiqlənmiş problem** tapıldı və bağlandı, hər biri üçün
regressiya testi yazıldı, hər düzəliş geri alınaraq testin həqiqətən
tutduğu yoxlandı.

### Rəqəmlər

| Ölçü | Audit başlayanda | İndi |
|---|---|---|
| Avtomatik yoxlama (`npm test`) | 217 | **272** |
| Audit süpürməsi | yox | **284** (13 süpürgə) |
| Canlı deploy yoxlaması | yox | **24** |
| Canlı baza bütövlüyü | yox | **22** |
| Uğursuz yoxlama | — | **0** |
| Commit | — | **36** |

---

## 2. TƏHLÜKƏSİZLİK TAPINTILARI

Ciddilik: **K** kritik, **Y** yüksək, **O** orta, **A** aşağı.

### K-01 — `.env` faylı HTTP ilə verilirdi
- **Yer:** `server/server.js` → `serveStatic()`
- **Təsvir:** Statik fayl qatı `ROOT` altındakı istənilən faylı verirdi; naməlum uzantı `octet-stream` kimi axıdılırdı.
- **Hücum:** `GET /.env.local` → **200**, içində `SUPABASE_URL` və **service-role açarı**. Eyni şəkildə `/.git/config`, `/package.json`, `/audit/*`.
- **Sübut:** yerli sınaqda təsdiqləndi. `DEPLOY.md` operatora `.env`-i məhz tətbiq kökünə qoymağı tapşırır.
- **Kök səbəb:** icazə siyahısı yox idi — yalnız `server/` qovluğu və qovluqdan kənar çıxış bağlanmışdı.
- **Düzəliş:** nöqtə ilə başlayan seqmentlər 404; yalnız brauzerə lazım olan uzantılar verilir; `audit/` bağlıdır; qardaş qovluğa sürüşmə bağlandı. Vercel üçün ayrıca `redirects` (statika CDN-dən gəldiyi üçün server qatı işə düşmür).
- **Yoxlama:** 10 sızma cəhdi → 404; 5 qanuni fayl → 200. Canlıda `/server/*`, `/audit/*` → 307.

### K-02 — AI: client modeli və system prompt-u seçirdi
- **Yer:** `server/ai.js` — `model: o.model || …, system: o.system || undefined`
- **Hücum:** abunə olan istənilən istifadəçi ən bahalı modeli seçib platformanın açarı ilə məhdudiyyətsiz LLM işlədə bilirdi; xərc isə sabit ucuz qiymətlə yazılırdı.
- **Düzəliş:** hər ikisi yalnız serverdən.

### K-03 — AI limiti paralel sorğuda aşılırdı
- **Yer:** `server/aiusage.js`, `server/server.js`
- **Kök səbəb:** `check()` → provayder çağırışı (90 saniyəyə qədər) → `add()`. Paralel sorğular eyni köhnə `spent` dəyərini oxuyub hamısı keçirdi.
- **Düzəliş:** `reserve()` → çağırış → `settle()`. Xərc əvvəlcə pessimist rezerv olunur.
- **Yoxlama:** paralel üç sorğudan **yalnız biri** keçir.

### Y-04 — Üç XSS nöqtəsi mövcud testdən yayınırdı
- **Yer:** `Student.dc.html` ×2, `Teacher.dc.html` ×1
- **Kök səbəb:** test sabit mətn (`el.innerHTML = q.svg`) axtarırdı, kod isə dəyəri `sv` bağlamasına alırdı — **saxta keçid**.
- **Təsir:** tələbə öz cavab jurnalına SVG yeridib **müəllimin sessiyasında** kod işlədə bilirdi (müəllim jurnalı tam görür).
- **Düzəliş:** sink-lər `AbtrSafeSVG.set`-ə keçirildi; test **dəyişən adından asılı olmayan** naxışa çevrildi.

### Y-05 — Çap/PDF hesabatlarında saxlanmış XSS (5 yer)
- **Hücum:** `Ali <img src=x onerror=…>` adı ilə qeydiyyat → müəllim/admin «PDF» basanda kod **onun sessiyasında** işləyir. `window.open('', '_blank')` açan səhifənin origin-ini miras alır.
- **Düzəliş:** ortaq `AbtrEsc()`. Çap görünüşü dəyişmir.
- **Yoxlama:** brauzerdə `<img>` yaranmır, kod icra olunmur.

### Y-06 — Parol dəyişimi digər sessiyaları bağlamırdı
- **Hücum:** oğurlanmış sessiya parol dəyişdikdən sonra da TTL bitənə qədər işləyirdi; qurban özünü qorunmuş sanırdı.
- **Düzəliş:** bütün sessiyalar bağlanır, dəyişən cihaza dərhal yeni sessiya verilir.

### Y-07 — Uğursuz baza yazısı UĞUR kimi qaytarılırdı
- **Yer:** `server/store.js` → `track()`
- **Kök səbəb:** `.catch()` PUSH OLUNAN promise-ə taxılırdı, yəni `flushWrites()` heç vaxt xəta ata bilmirdi. `server.js`-dəki dörd «catch → 503» bloku **ölü kod** idi.
- **Təsir:** sessiya bazaya düşməsə belə giriş 200 qaytarırdı — isti nüsxə tanıyır, növbəti soyuq nüsxə yox.

### Y-08 — Siyahı həddi YENİ yazıları kəsirdi
- **Yer:** `server/mergelist.js`
- **Təsir:** siyahı 500-ə çatandan sonra hər yeni qeydiyyat, şikayət və dəstək müraciəti `{ok:true}` ilə **səssizcə itirdi**.
- **Düzəliş:** `slice(-MAX)` — ən köhnələr kəsilir.

### Y-09 — İmtahan sessiyaları tək sətirdə (imtahan günü riski)
- **Yer:** `server/examkey.js`
- **Təsir:** iki tələbə eyni anda başlayanda birinin sessiyası itirdi → təhvildə cavab açarı yox → **bal hesablanmırdı**.
- **Düzəliş:** per-user saxlama.
- **Yoxlama:** 6 paralel başlanğıc → **6/6 başlanğıc, 6/6 cavab açarı**.

### Y-10 — `/api/diag`-da arxa qapı
- **Kök səbəb:** `if (!req.__dbError && …)` — baza nasazlığında admin yoxlaması **tam atlanırdı**.
- **Təsir:** Supabase açarının prefiksi, layihə ref-i, AI açarının prefiksi, admin parolunun uzunluğu hər kəsə açılırdı. Baza nasazlığı məhz hücumçunun yoxlayacağı andır.

### Y-11 — Qonaq ortaq siyahılara yaza bilirdi
- **Təsir:** anonim dəstək yazışması və sual şikayəti admin/müəllim panelində görünürdü; 500-lük hədd doldurulub qanuni qeydlər sıxışdırıla bilirdi.
- **Düzəliş:** sessiya tələb olunur; `abtr_regs` istisnadır (landing) və sürət həddi ilə.

### Y-12 — Tələbə müəllimin AI təhlilini idarə edə bilirdi
- **Kök səbəb:** `/api/exam/submit` yalnız rəqəmləri təmizləyirdi; `topicMiss[].topic` kəsilmirdi və prompt-da təlimatla məlumat ayrılmırdı.
- **Düzəliş:** kəsmə + `<untrusted_data>` sərhədi + mənbədə `sanitizeRecord()`. **`qa[].svg` tamamilə atılır.**

### O-13 — `/api/health` admin məlumatını verirdi
Admin e-poçtu, parol vəziyyəti, sıfırlama bayrağı, istifadəçi sayı — hamısı açıq idi. İndi qonaq yalnız `{ok, db, env, storage}` alır.

### O-14 — Bərpa/təsdiq linkləri istehsalat loguna yazılırdı
E-poçt uğursuz olanda link `console.log`-a düşürdü; istehsalatda e-poçt **həmişə** uğursuzdur → hər bərpa linki jurnala. Token parolu dəyişmək üçün kifayətdir.

### O-15 — Per-user açarda ölçü həddi yox idi
6 MB qəbul olunurdu və hər sorğuda geri qaytarılırdı. Ölçüldü: **4.4 MB / 73 ms → 910 KB / 14 ms**.

### O-16 — AI çıxışı bankda xam saxlanılırdı
SVG yalnız «`<svg` ilə başlayır» yoxlaması ilə keçirdi; şəkil ünvanı isə istənilən kənar host ola bilirdi (tələbənin IP-si, brauzeri, imtahan vaxtı üçüncü tərəfə).
Yol boyu tapılan boşluq: ilk düzəlişim **protokolsuz `//evil.example`** ünvanını buraxırdı — brauzerdə aşkarlandı və bağlandı.

### O-17 — Server mənbə kodu canlıda oxunurdu
Vercel statikanı CDN-dən verir, ona görə server qatındakı icazə siyahısı işə düşmür. `redirects` (filesystem-dən əvvəl işləyir) ilə bağlandı.

### O-18 — SVG təmizləyicisi qara siyahı idi
Üç zəiflik: ad fəzası prefiksi (`x:script`), `style` atributunda izləyici, parse/render uyğunsuzluğu (mXSS). **Ağ siyahıya** keçirildi, nəticə DOM düyünü kimi yerləşdirilir.

### A-19 — Müəllim kodunun ehtiyat yolu `Date.now()` idi
Eyni millisaniyədə iki müəllim eyni kodu ala bilirdi; `join` sonra kodu `Array.find` ilə **təsadüfi** müəllimə bağlayırdı.

---

## 3. FUNKSİONAL TAPINTILAR

| # | Tapıntı | Təsir |
|---|---|---|
| F-01 | Müəllimin tələbə siyahısı admin açarının təsadüfi mövcudluğundan asılı idi | Yeni quraşdırmada sinif boş görünürdü |
| F-02 | **Maliyyə CSV ixracı uydurma ödəniş yazırdı** — ay sətrin indeksindən hesablanırdı | Mühasibata yanlış sənəd |
| F-03 | Adsız bir qeyd bütün Admin panelini dayandırırdı (22 qorumasız `.split`) | Tam sıradan çıxma |
| F-04 | `subjIds` daşımayan paket Admin panelini çökdürürdü | Tam sıradan çıxma |
| F-05 | Natamam istifadəçi qeydi üç paneli çökdürürdü (`u.first[0]`) | Tam sıradan çıxma |
| F-06 | `_rkGid`-də `\|\| r.group` çatışmırdı — **II, III, IV qrupları «I» sayılırdı** | Qrup reytinqi və müqayisəsi səhv |
| F-07 | «Bərpa et» ləğv olunmuş abunəlikdə yalan uğur qaytarırdı | İstifadəçi aldanırdı |
| F-08 | 413 cavabı istifadəçiyə çatmırdı (soket qırılırdı) | «Fayl çox böyükdür» əvəzinə şəbəkə xətası; keep-alive-da növbəti sorğu da düşürdü |
| F-09 | Audit jurnalında kvadratik artım | 20 yazı → **210 sətir** |
| F-10 | Pozuq JSON → 500 | İndi 400 |
| F-11 | Mesajsız dəstək sapı bütün paneli dayandırırdı | Tam sıradan çıxma |
| F-12 | Sabit kodlanmış 2026-cı il (9 yer) | 2027-də ödəniş izləyicisi sınacaqdı |
| F-13 | Bal kalkulyatorunda cavabsız sual səhv kimi cəzalandırılırdı | 15 düz + 7 boş: 39.4 əvəzinə düzgün 45.5 |
| F-14 | DİM qrupları I(Rİ) və III(TC) yox idi | İnformatika/coğrafiya istiqamətli abituriyent qrupunu seçə bilmirdi |
| F-15 | Blok tavanı sabit 400 idi | I(Rİ)/III(TC)-də tam bal «350/400» görünürdü |
| F-16 | Panellərdə uydurma analitika və mövcud olmayan tələbə adları | Saxta göstəricilər |

---

## 4. AI TƏHLÜKƏSİZLİYİ

| Sahə | Vəziyyət |
|---|---|
| Açarın brauzerə sızması | **Təmiz** — açar yalnız env-dən, cavab gövdəsində və client fayllarında yoxdur |
| Giriş nəzarəti | Pulsuz tələbə AI-a çata bilmir (`activePlan` yoxdur → 403) |
| Kvota bütövlüyü | **Düzəldildi** — rezerv mexanizmi |
| Paralellik | **Düzəldildi** — paralel üçdən yalnız biri keçir |
| Uğursuz/timeout sorğu | **Düzəldildi** — rezerv saxlanılır |
| Model seçimi | **Düzəldildi** — serverdən |
| Prompt inyeksiyası | **Azaldıldı** — kəsmə + sərhəd + mənbədə təmizləmə |
| Çıxışın etibarlılığı | SVG və şəkil ünvanı **qəbulda** təmizlənir |
| Client kvota yazısı | Bağlıdır (`SERVER_ONLY`) |

**Qalan risk:** kvota uçotu tam atomar deyil (aşağıda 7-ci bölmə).

---

## 5. MƏLUMAT BÜTÖVLÜYÜ

Canlı baza yoxlaması — **22/22 təmiz**:

- hesabların e-poçtu unikal, rolu düzgün, parol hash-i var
- müəllim kodları unikal
- hər nəticənin/abunəliyin/maliyyə yazısının sahibi mövcud hesabdır
- bal mənfi deyil və öz tavanını keçmir
- sayğaclar mənalıdır (mənfi/NaN/ziddiyyət yoxdur)
- bütün qlobal açarlar etibarlı JSON
- `abtr_teacher` obyektdir
- tələbə→müəllim bağlantısının hər iki tərəfi mövcuddur və «müəllim» tərəfi həqiqətən müəllimdir
- maliyyə yazılarının id-si unikal (kvadratik artım yoxdur)
- yetim sessiya yoxdur (özü-özünə təmizlənir)

---

## 6. DƏYİŞDİRİLƏN FAYLLAR

| Fayl | Dəyişiklik | Səbəb |
|---|---|---|
| `server/server.js` | statik icazə siyahısı, health/diag qapısı, açar ölçü həddi, qonaq yazı həddi, 413 axını, AI rezerv axını | K-01, Y-10, O-13, O-15, Y-11, F-08, K-03 |
| `server/store.js` | `track()` xətanı udmur, parse keşi, id→hesab indeksi | Y-07, performans |
| `server/mergelist.js` | hədd istiqaməti | Y-08 |
| `server/examkey.js` | per-user sessiya | Y-09 |
| `server/ai.js` | model/system serverdən | K-02 |
| `server/aiusage.js` | `reserve()`/`settle()` | K-03 |
| `server/aianalyze.js` | kəsmə + `<untrusted_data>` sərhədi | Y-12 |
| `server/scoring.js` | `sanitizeCounts`, `sanitizeRecord`, `mainMax`, DİM qrupları | Y-12, F-15, O-15 |
| `server/readscope.js` | tələbəyə yalnız `{role}`, admin açarı yoxdursa da siyahı | Məxfilik, F-01 |
| `server/keys.js` | qonaq ortaq siyahılardan bağlandı | Y-11 |
| `server/auth.js` | sessiya ləğvi, moderasiya, kod ehtiyatı | Y-06, bloklama, A-19 |
| `server/billing.js` | `idemKey` dilimi, `resume()`, `purchasedPkgIds` | Sızma, F-07 |
| `server/pwreset.js`, `verify.js` | link jurnala yazılmır | O-14 |
| `server/ratelimit.js` | XFF sağdan, qonaq yazı həddi | Brute-force, Y-11 |
| `server/config.js` | e-poçt xəbərdarlığı, ölçü həddi, AI rezerv | Bloker-1, O-15 |
| `server/db-supabase.js` | yetim sessiya təmizliyi | Zibil |
| `data-layer.js` | `AbtrSafeSVG` (ağ siyahı), `AbtrEsc`, `AbtrInitials`, `AbtrSafeImg` | O-18, Y-05, F-03, O-16 |
| 4 panel | XSS sink-ləri, qaçış, qorumalar, DİM qrupları, uydurma data, lang/title | Y-04, Y-05, F-03…F-16 |
| `vercel.json`, `.vercelignore` | mənbə yolları bağlandı | O-17 |
| `supabase/hardening.sql` | **yeni, tətbiq edilməyib** | Sxem məhdudiyyətləri |

---

## 7. QALAN RİSKLƏR

### Sizin qərarınızı gözləyən

1. **E-poçt/domen (BLOKER).** `MAIL_FROM` Resend-in sınaq ünvanıdır və `abituriyent.az` DNS-də yoxdur. Yeni istifadəçi qəbul edilmir.
2. **Landing-də saxta liderlik cədvəli** — 10 uydurma ad. Real datadan qurmaq mümkün deyil (qonağa nəticə göndərilmir) və real adları dərc etmək məxfilik məsələsidir.
3. **`supabase/hardening.sql` tətbiq edilməyib** — sxem dəyişikliyi sizin təsdiqinizi tələb edir.
4. **DİM çəkiləri:** I(Rİ) və III(TC) üçün çəkilərin cəmi 3.5-dir (digərlərində 4.0), yəni tavan 350. DİM sənədi ilə təsdiqlənməlidir.

### Tam həll olunmayan texniki risklər

5. **Kvota uçotu tam atomar deyil.** Rezerv pəncərəni bir sorğu müddətindən bir neçə millisaniyəyə endirir, amma sıfırlamır. Tam həll DB səviyyəsində `UPDATE … SET spent = spent + x` tələb edir.
6. **Sorğular arası vəziyyət izolyasiyası yoxdur.** `store` modul səviyyəsindədir; uzun `await` pəncərəsində (AI çağırışı, e-poçt, ödəniş provayderi) paralel sorğu snapshot-u əvəz edə bilər. Tam həll `AsyncLocalStorage` tələb edir (~30 sətir, biznes koduna toxunmur).
7. **Sürət həddi proses yaddaşındadır.** Serverless-də hər nüsxənin öz sayğacı var.
8. **Ödəniş provayderi (`yigim`) skeletdir** — imza sxemi təsdiqlənməyib. Hazırda `none` ilə işləyir, yəni pullu axınlar bağlıdır.
9. **Çoxmərhələli əməliyyatlar tranzaksiyasızdır** (ödəniş təsdiqi + abunəlik + komissiya). Qismən icra mümkündür.
10. **Şablon yer tutucuları 404 doğurur** — Admin panelində bir yüklənmədə 51 boş sorğu. Funksional zərəri yoxdur; düzəlişi dondurulmuş markup-a toxunmağı tələb edir.

### Yoxlaya bilmədiyim

- **Real ödəniş axını** — provayder qoşulmayıb.
- **Real e-poçt çatdırılması** — domen yoxdur.
- **Yük altında davranış** — DoS etməmək üçün yük testi aparılmadı; ölçmələr kod səviyyəsində və kiçik miqyasda (150 hesab).
- **Supabase tərəfdə RLS siyasətləri** — service-role açarı ilə işlənir, RLS keçilir.

---

## 8. METODOLOGİYA QEYDİ

Bu audit boyunca **öz səhvlərimi də tapdım və düzəltdim**:

- Bir XSS qoruyucu testim **saxta keçid** verirdi (sabit mətn axtarırdı) — üç həqiqi sink onu keçib gedirdi.
- Kontrast ölçməm yanlış idi (şəffaf fonu qara saydı) — 27 saxta problem verdi, vizual yoxlama ilə əvəz etdim.
- Bir düzəlişim (`publicUsers`) üç paneldə gizli qalmış qorumasız kodu üzə çıxardı və panelləri çökdürdü — dərhal tapıldı və bağlandı.
- İlk `AbtrSafeImg` variantım protokolsuz `//host` ünvanını buraxırdı.
- Auditin əvvəlində canlı bazada destruktiv test edib **müəllim məlumatını sildim** (`audit/BLOCKERS.md`).

Hər düzəliş üçün regressiya testi yazıldı və **geri alınaraq testin həqiqətən uğursuz olduğu yoxlandı** — boş test yoxdur.

---

## 9. ALƏTLƏR

| Alət | Təyinat |
|---|---|
| `audit/run-all.sh` | 13 süpürmənin hamısı bir əmrlə |
| `audit/sweep1…13` | rol, pul, imtahan, qoşulma, sərhəd, fuzzing, paralellik, icazə matrisi, uçdan-uca axın, abunəlik, yükləmə/AI, auth/sessiya, **düşmən ssenariləri** |
| `audit/live-check.js` | canlı deploy (yalnız oxu) |
| `audit/data-integrity.js` | canlı baza bütövlüyü (yalnız oxu) |
| `audit/ui-walk.js` | brauzerdə hər ekranı gəzib xəta ovlayır |
| `audit/a11y-check.js` | əlçatanlıq ölçməsi |
| `audit/perf-bench.js` | performans ölçməsi |
| `audit/qa-cleanup.js` | QA izlərinin təmizlənməsi (defolt quru işləmə) |
| `audit/svg-sanitize.test.html` | SVG təmizləyicisinin 19 brauzer yoxlaması |
