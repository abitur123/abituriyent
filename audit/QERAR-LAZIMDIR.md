# SİZİN QƏRARINIZ LAZIM OLAN MƏSƏLƏLƏR

Bu faylda **düzəltmədiyim** tapıntılar var. Hamısı ölçülüb və təsdiqlənib,
amma hər biri ya dondurulmuş qaydaya (DİM formulları, dizayn), ya da
biznes qərarına toxunur. Ona görə qərarı sizə buraxıram — auditi
dayandırmadan davam etdim.

---

## 1. ✅ HƏLL OLUNDU — I mərhələdə maksimal bal 300 deyil, 277.3 idi

> **Qərarınız:** DİM-in rəsmi düsturuna görə kök səbəbi tap, yalnız lazım olanı düzəlt, testlə təsdiqlə.
>
> **Kök səbəb:** formul DEYİL, onun **yanlış köçürülməsi** idi. Orijinal dizayn faylında
> (`design_handoff_abituriyent/Abituriyent App.dc.html`) əmsallar düzgün idi — tədris dili `5/2`,
> riyaziyyat `25/8`, xarici dil `100/37` və 23 qapalı. Backend-ə köçürülərkən (ilk commit `1306951`)
> `100/50`, `100/25` və 22 qapalı yazıldı. «Dondurulmuş» `CLAUDE.md` qeydi də həmin yanlış köçürmə idi.
> Panellərin öz `BLOK_COUNTS`-u isə xarici dil üçün hələ də 23 deyirdi — kod öz-özünə zidd idi.
>
> **DİM qaydası:** NB = 100 × (qapalı + kod + 2·yazılı) / maksimal xam bal → 40, 32, 37.
> Mənbə: [azedu.az](https://azedu.az/bakalavr-ve-sinaq-imtahanlari/18915/buraxilish-imtahanlarinda-ballarin-hesablanma-qaydasi-izahli-ve-sade-formada/).
>
> **Düzəldildi:** `dim-scoring.js` (server də bunu işlədir), üç panelin `SCORING_BLOK`-u, `CLAUDE.md`,
> `BACKEND-INTEGRATION.md`. Yoxlama: `server/stage1.test.js` (42) — hər paneldən düsturu çıxarıb
> işlədir; köhnə kodda 14 yerdə uğursuz olur. Səhvsiz iş indi **300**.
>
> **Açıq qalan:** canlı bazada köhnə düsturla saxlanmış 23 Buraxılış nəticəsi var, 22-si yeni
> düsturla dəyişər (−2 … +4 bal, orta +0.3). Onları yenidən hesablamaq ayrıca qərardır.

### Əvvəlki qeyd (tarixçə üçün)

`dim-scoring.js`-dəki formullar **dondurulub** (CLAUDE.md: «never change»),
ona görə **toxunmadım**. Amma rəqəmlər belədir:

| Fən | Qapalı | Kod | Yazılı | Xam düstur nəticəsi | Verilən NB |
|-----|-------:|----:|-------:|--------------------:|-----------:|
| Tədris dili (az) | 20 | 0 | 10 | 80.0 | **80** |
| Riyaziyyat (math) | 13 | 5 | 7 | 128.0 | **100** (kəsilir) |
| Xarici dil (eng) | 22 | 0 | 7 | 97.3 | **97.3** |
| **CƏM** | | | | | **277.3** |

Yəni:

* **Səhvsiz yazan abituriyent 300 yox, 277.3 alır.** Panel isə «/300» göstərir.
* **Tədris dilində tavan 80-dir.** Düsturdakı bölən 50-dir, amma maksimal
  xam bal `2×10 + 20 = 40`. 100 almaq üçün bölən 40 olmalıdır.
* **Xarici dildə tavan 97.3-dür.** Bölən 37, maksimal xam bal `2×7 + 22 = 36`.
* **Riyaziyyatda əksi baş verir:** maksimal xam bal 32, bölən isə 25.
  32-nin 25-i kifayətdir — yəni **7 xam bal itirən abituriyent yenə də
  tam 100 alır** və bu fərq nəticədə görünmür.

Qərar variantları:

1. **Toxunma** — DİM sənədi belədirsə, olduğu kimi qalsın. (indiki vəziyyət)
2. Yalnız **göstəricini** düzəlt: «/300» əvəzinə həqiqi tavan yazılsın.
3. Bölənləri düzəlt (40 və 36) — bu, **formulu dəyişmək** deməkdir,
   ona görə yalnız sizin açıq göstərişinizlə edərəm.

## 2. ✅ HƏLL OLUNDU — I(Rİ) və III(TC) qruplarında tavan 400 yox, 350 idi

> **Qərarınız:** yalnız bu iki qrupun səhv köçürülmüş əmsallarını DİM qaydasına görə düzəlt; canlı data/miqrasiya yox;
> əlaqəli testləri yenilə; başqa qruplara və hesablama məntiqinə toxunma.
>
> **Kök səbəb:** bu iki altqrup orijinal dizaynda yox idi, sonradan əlavə olunarkən çəkilər yanlış yazıldı.
> DİM qaydası hər qrupda iki fənn ×1.5, biri ×1.0 → 400.
> I(Rİ): riyaziyyat 1.5, **fizika 1.5** (kodda 1 idi), informatika 1.
> III(TC): tədris dili 1.5, **tarix 1.5** (kodda 1 idi), coğrafiya 1.
> Mənbələr: [uniaz.info — 1-ci qrup](https://uniaz.info/qruplar/1ci-qrup),
> [AZƏRTAC — III qrupun altqrupları](https://azertag.az/xeber/iii_qrupa_daxil_olan_ixtisaslar_dil_tarix_ve_tarix_cografiya_altqruplarina_bolunecek-1909996).
>
> **Düzəldildi:** 3 panelin `mainW`-si, Admin kalkulyatorunun qrup siyahısı, `dim-scoring.js GROUPS`,
> `server/scoring.js MAIN_W`, `CLAUDE.md`, `BACKEND-INTEGRATION.md`. Hər altı qrupun tavanı indi 400.
> Yoxlama: `dimgroups.test.js`, `scoreguard.test.js` — köhnə çəkilərdə 10 yerdə uğursuz olur.
> Canlı bazada bu qruplarda nəticə və tələbə yoxdur — data dəyişmədi.
> Liderlikdəki `mx >= 350` şərtinə toxunulmadı (hesablama məntiqi, 400 ilə də düzgün işləyir).

### Əvvəlki qeyd (tarixçə üçün)

Çəki cəmləri: I(RK) 4.0, **I(Rİ) 3.5**, II 4.0, III(DT) 4.0, **III(TC) 3.5**, IV 4.0.
Hər fənnin maksimal NB-si 100 olduğuna görə tavanlar 400 / **350**-dir.

Server tərəfi bunu **artıq düzgün hesablayır** (`mainMax(groupId)` çəkiləri
toplayır), yəni saxta bal göndərmək mümkün deyil. Amma informatika və
coğrafiya istiqamətli abituriyent digərləri ilə **eyni cədvəldə** 50 bal
aşağıdan başlayır. Bu, DİM-in öz qaydasıdırsa problem yoxdur; deyilsə,
çəkilər düzəlməlidir.

## 3. ⏸ QƏRAR VERİLDİ — TOXUNULMUR: Landing-də liderlik cədvəli uydurmadır

> **Qərarınız (16.09.2026):** toxunma — reklam məqsədli nümunə kimi olduğu kimi qalır.

### Əvvəlki qeyd

Landing səhifəsindəki «Liderlik cədvəli» adlar və ballar **kodda sabit
yazılıb**, real nəticələrdən gəlmir. Reklam məqsədli nümunədirsə qalsın;
ziyarətçi onu real hesab edirsə, yanıltmadır. Sildirmək və ya «nümunə»
etiketi qoymaq sizin qərarınızdır — dizayna toxunduğuna görə özüm etmədim.

## 4. `supabase/hardening.sql` tətbiq olunmayıb

Fayl hazırdır və **təkrar icra oluna bilən** şəkildə yazılıb (heç bir sətir
silinmir, uyğunsuzluq olsa məhdudiyyət atlanır). Tətbiq etsəniz:

* müəllim kodu unikal olur (paralel qeydiyyatda eyni kod riski bağlanır);
* komissiya dublikatı bazada bloklanır;
* rol/maliyyə növü üçün CHECK əlavə olunur;
* yetim sətirləri görmək üçün `abtr_orphans` görünüşü yaranır.

Supabase konsolunda yalnız oxu icazəm olduğuna görə **icra etmədim**.
Tətbiq: Supabase → SQL Editor → faylı yapışdırıb Run.

## 5. ✅ QƏRAR VERİLDİ — E-poçt domeni və göndərən ünvanı

> **Qərarınız (16.09.2026):** hələlik təsdiq Admin panelindən işləsin; domen qoşulanda e-poçt təsdiqi və ya OTP/SMS sistemi qurulacaq.
>
> **Canlıda ölçüldü:** yeni qeydiyyatda məktub GÖNDƏRİLMİR (`mailed=false`) — Resend sınaq göndəricisi yalnız hesab sahibinə göndərir.
>
> **Edildi:** Admin «E-poçt təsdiqi» axını yerli serverdə uçdan-uca yoxlandı (gözləyənlər siyahısı → təsdiq → giriş işləyir; tələbə 403 alır).
> Landing mətni «yeni link istəyin» əvəzinə «Administrator təsdiqlədikdən sonra daxil ola biləcəksiniz» deyir.
> Yolüstü tapılan SIZMA bağlandı: qeydiyyat cavabı Resend hesab sahibinin şəxsi e-poçtunu hər kəsə göstərirdi (`9a51973`).
>
> **Sonrakı iş (domen qoşulanda):** Resend-də domen təsdiqi + Vercel-də `MAIL_FROM`, və ya OTP/SMS.

### Əvvəlki qeyd

Qeydiyyat təsdiqi və şifrə bərpası real e-poçt tələb edir. Göndərən domeni
və SPF/DKIM qurulması sizin infrastruktur qərarınızdır — kod tərəfi hazırdır
və konfiqurasiya yoxdursa **saytı yıxmır**, yalnız xəbərdarlıq yazır
(bu, əvvəl fatal idi və saytı ~7 dəqiqə söndürmüşdü; düzəldilib).

## 6. ⏸ QƏRAR VERİLDİ — TOXUNULMUR: Vendor qovluğunda 3 MB Babel

> **Qərarınız (16.09.2026):** toxunma — istifadəçiyə göndərilmir, gələcək JSX komponentləri üçün qalır.

### Əvvəlki qeyd

`vendor/babel.min.js` (3.1 MB) deploy-a düşür, amma **istifadəçiyə heç vaxt
göndərilmir** — brauzer şəbəkə jurnalında yoxlandı, yalnız `.jsx` idxalı
olanda yüklənir, panellərdə isə bütün `x-import`-lar adi `.js` faylıdır.
Yəni bu, istifadəçi üçün yavaşlıq deyil, sadəcə deploy ölçüsüdür.
Silmək təhlükəsizdir, amma gələcəkdə JSX modul əlavə etsəniz lazım olacaq.

## 7. ⏸ QƏRAR VERİLDİ — TOXUNULMUR: Şablon bağlanmadan əvvəl 6 uğursuz şəbəkə sorğusu

> **Qərarınız (16.09.2026):** toxunma — CDN-dən statik 404-dür, funksiya xərci yoxdur, görünüşə təsiri yoxdur.

### Əvvəlki qeyd

Landing-də `<use href="{{ ... }}">` şəklində SVG ikon istinadları var.
Brauzer HTML-i şablon bağlanmadan ƏVVƏL oxuyur və `{{ themeIcon }}` kimi
mətni ünvan sanıb sorğu göndərir — hər açılışda 6 ədəd 404.

Zərəri: görünüşə **təsiri yoxdur**. DÜZƏLİŞ (16.09.2026, canlıda ölçüldü): əvvəl burada «Vercel-də hər biri funksiya çağırışına çevrilir» yazılmışdı — bu YANLIŞ idi. Bu yollar vercel.json-da funksiyaya yönləndirilmir; cavab `X-Vercel-Id: fra1::…` (yalnız edge) ilə CDN-dən statik 404 kimi gəlir, API isə `fra1::iad1::…` (funksiya). Yəni funksiya xərci YOXDUR — yalnız brauzer konsolunda 6 xəta və 6 lazımsız kiçik sorğu. Düzəlişi ikon dəyərlərinin hamısını dəyişməyi tələb
edir (`'#ic-x'` → `'ic-x'` və markup-da `href="#{{ ... }}"`), yəni
dondurulmuş markup-da onlarla yerə toxunmaq lazımdır. Riskə dəyərmi —
sizin qərarınız.

## 8. ✅ HƏLL OLUNDU — Bal real cavablardan yox, client-in sayğaclarından hesablanırdı

> **Qərarınız (16.09.2026):** tam həll — cavablar serverdə yoxlansın (plan: 1 + 2). Kod sualı ədəd kimi. Köhnə nəticələr: əvvəl hesabat.
>
> **Yolüstü tapılan CANLI SƏHV:** paket imtahanlarında hər qapalı sualın «düzgün cavabı» **A** sayılırdı.
> Canlı 28 nəticədəki 492 qapalı sualın hamısı belə idi; tələbə A seçdikcə bal alırdı. Üç səbəb üst-üstə düşürdü:
> sessiya açılmırdı, açar gəlsə də tətbiq olunmurdu (`correct === undefined` şərti), serverin açarı `opts[].correct` bayrağını oxumurdu.
>
> **Edildi (commit `1514624`, `1b21bb6`):**
> 1) admin paketi, müəllim paketi və bərpa yolunda sessiya açılır; server açarı mütləq tətbiq olunur;
> 2) cavablar açar sorğusu ilə gəlir, server öz bankı ilə qiymətləndirir, **sonra** açarı verir; təhvildə client sayğacları atılır;
>    qiymətləndirmə yalnız ilk açar sorğusunda (kilid); bankda olmayan sual → `verified:false`;
> 3) kod sualı panel və serverdə ədəd kimi; yazılı cavabda Azərbaycan «İ» düzgün normallaşdırılır.
>
> **Sübut:** panelin öz kodu ilə real paket imtahanı (brauzer, yerli server) — açardan əvvəl düzgün cavablar `[0,0,0,0,0,0]`,
> sonra `[2,1,2,1,2,1]`; server: verified:true, 4 düz, A seçimi səhv, bal 10/300. `examgrade.test.js` (27), `sweep16-grading.js` (15).
>
> **AÇIQ QALAN (qərar gözləyir):**
> · canlı 28 nəticə səhv açarla hesablanıb — hesabat `audit/regrade-report.md` (yerli, real adlar olduğu üçün commit edilmir): 27-si dəyişir, orta bal 14.6 → 8.6;
> · sessiyasız təhvil hələ `verified:false` kimi qəbul olunur (keçid dövrü).

### Əvvəlki qeyd

`/api/exam/submit` nəticəni `tc` sayğaclarından hesablayır (neçə qapalı düz,
neçə kod düz, neçə yazılı düz) — **real cavablardan yox**. Yəni API-yə çıxışı
olan istifadəçi imtahanı ÜMUMİYYƏTLƏ vermədən nəticə göndərə bilir. Bal
tavanla məhdudlaşır, amma tavan da kifayət qədər yüksəkdir.

**İndi nə edildi.** Təhvil real imtahan sessiyasına bağlandı: sessiya
sahibinə aid olmalı, vaxtı keçməməli, BİR dəfə işlədilməli və sual sayı
qeyddəki `total`-dan az olmamalıdır. Sessiyalı qeyd `verified: true`,
sessiyasız qeyd isə `verified: false` işarələnir və **rədd edilmir** —
köhnə keşdəki panel və ya açar sorğusu alınmamış imtahan üzündən dürüst
nəticə itməsin deyə.

**Sizin qərarınız.** Keçid dövrü bitəndən sonra (bütün istifadəçilər yeni
`abtr-sync.js`-i yüklədikdən sonra, adətən bir neçə gün) sessiyasız təhvili
tamamilə rədd etmək olar. O vaxta qədər `verified: false` qeydlərin sayına
baxıb qərar verin.

**Tam həll** panelin cavabları serverə göndərməsini tələb edir — server
onsuz da cavab açarına sahibdir (`examkey.bankIndex`) və `scoreAttempt()`
funksiyası hazırdır. Amma bu, dondurulmuş imtahan axınına toxunur, ona görə
özüm etmədim.

## 9. ✅ HƏLL OLUNDU (qismən) — Admin eyni istifadəçi siyahısını İKİ dəfə alır

> **Qərarınız (16.09.2026):** «Ekranı real data ilə bağla + təmizlə».
>
> **Araşdırma nəticəsi — gözlənilənlə üst-üstə düşmədi.** Sizə dediyim
> «ekranda 2 nümunə istifadəçi var» qeydi state-ə əsaslanırdı; ekranın
> ÖZÜNÜ isə axtaranda məlum oldu ki, **Admin panelində «İstifadəçilər»
> cədvəlinin markup-u yoxdur**. `Admin.dc.html` həmin ekran üçün məntiq
> saxlayır (`adminUsers`, `userSearch`, abunə dialoqu, `setUserStatus`,
> `saveSub`, `deleteUser`), amma şablonda nə `{{ adminUsers }}`, nə
> `{{ userSearch }}`, nə də `{{ adminStats }}` işlənir. Markup **Student və
> Teacher** panellərindədir — `sc-if="{{ isAdmin }}"` altında.
>
> **⚠️ Öz səhvimi düzəldirəm (eyni gün):** əvvəlcə bura «heç bir paneldə
> əlçatan deyil» yazmışdım və həmin markup-u silmişdim. SƏHV İDİ. Axtarışım
> yalnız `screen:'admin'` hərfi təyinatını yoxlamışdı; naviqasiya isə
> `go(n.id)` ilə işləyir: yan menyudakı `id:'admin'` bəndi `adminOnly:true`-dur,
> yəni **admin rolu ilə girəndə görünür** və klik `screen`-i 'admin' edir.
> Canlı yoxlamada (audit serveri, admin hesabı) müəllim panelində «Admin»
> bəndinə klikdən sonra bölmə BOŞ qaldı — silmə real ekranı sındırmışdı.
> Silmə **tam geri qaytarıldı**, fayllar əvvəlki vəziyyətdədir (dəyişiklik
> commit olunmamışdı, canlıya getməmişdi). Yəni: tələbə/müəllim panelindəki
> admin bölməsi admin üçün İŞLƏYƏN ekrandır və ona toxunulmamalıdır.
> Əlçatmayan yalnız `Admin.dc.html`-dəki `adminUsers` məntiqidir (orada
> markup yoxdur).
>
> **Görünən idarəetmə onsuz da canlıdır:** «Tələbələr» və «Müəllimlər»
> tabları `_accounts()` ilə birbaşa `abtr_users`-dən qurulur, abunə düyməsi
> (`_subCtl`) `/api/admin/set-sub`-a gedir, silinmiş müəllim
> `AbtrMod.deletedTeachers()` ilə siyahıdan çıxır.
>
> **Ona görə ekrana yeni məntiq BAĞLAMADIM.** Əvvəlcə yazmışdım (siyahını
> `abtr_admin.adminUsers`-dən doldurmaq, blok/abunə/silmə düymələrini serverə
> bağlamaq), sonra geri qaytardım: heç vaxt render olunmayan ekrana xidmət
> edir və 4 saniyədə bir 525 hesabı boş yerə emal edirdi.
>
> **Edilən faktiki düzəliş — siyahının İKİ nüsxəsi:** oxunuşda server
> `adminUsers`-i `abtr_users`-dən qurur, panel isə snapshot-ı olduğu kimi
> geri yazırdı — nəticədə həmin yüzlərlə hesab `abtr_admin`-in İÇİNDƏ ikinci,
> köhnələn nüsxə kimi saxlanılırdı. İndi `saveAdmin` onu göndərmir, server də
> yazıda kəsir. Canlı yoxlandı: tam snapshot geri yazıldı, saxlanan obyektdə
> `adminUsers` qalmadı, digər 9 açar toxunulmadı.
>
> **Sizə qalan qərar:** «İstifadəçilər» ekranı bərpa edilsin? Dizayn dondurulduğu
> üçün YENİ ekran əlavə etmədim. Bərpa istəsəniz, markup Student/Teacher
> panellərində hazır qalıb və məntiq Admin-dədir. Əlavə olaraq: hesabı
> **birdəfəlik silən server endpointi yoxdur** — silmə yalnız «girişi bağla»
> (moderasiya siyahısı) kimi edilə bilər, data məhv edilmədən.
>
> **Qərarınız (2, 16.09.2026):** «Serverə bağla» — həmin işləyən ekranın
> düymələri arxasına real əməliyyat qoyulsun.
>
> **Edildi (Student.dc.html + Teacher.dc.html, görünüş dəyişmir):**
>
> * **«Blokla» / «Aktivləşdir»** → `abtr_moderation`. Serverin `auth.js`-i onu
>   hər sorğuda tətbiq edir və hesabın AÇIQ sessiyasını dərhal ləğv edir.
>   *Canlı yoxlandı:* audit serverində QA hesabı ekrandakı düymə ilə bloklandı →
>   server siyahısında göründü → «Aktivləşdir» ilə çıxarıldı (hesab təmiz qaldı,
>   real istifadəçiyə toxunulmadı).
> * **«Abunə» dialoqu** → `/api/admin/set-sub` (aktiv → grant, ləğv/bitib →
>   cancel; «sınaq» serverdə ayrıca vəziyyət olmadığına görə sorğu getmir),
>   **kredit** → `/api/admin/ai-credit`, yalnız dəyər DƏYİŞƏNDƏ. Bu, Admin
>   panelindəki `_subCtl` ilə eyni yoldur. Ödəniş ledgerinə yazdığına görə
>   canlı sınaq ETMƏDİM — kod eyni mövcud yolu çağırır.
> * **«Sil»** → hesab `abtr_moderation`-da «silinmiş» kimi işarələnir: giriş
>   bağlanır, **data məhv edilmir**. `AbtrMod.deleteStudent` qəsdən işlədilmir —
>   o, tələbənin nəticələrini də silir. Təsdiq mətni «birdəfəlik silmək»
>   əvəzinə «girişi bağlanacaq» oldu, çünki köhnə mətn yalan vəd edirdi.
>
> **Hələ də sizin qərarınız:** hesabı **həqiqətən** silən server endpointi
> yoxdur (GDPR tipli «tam silmə» tələbi olsa, ayrıca qurulmalıdır).
>
> **Test:** `server/adminusers.test.js` (29 yoxlama) — tək mənbə qaydasını,
> ekranın admin üçün əlçatan olduğunu (silinməsin deyə) və düymələrin serverə
> getdiyini qeydə alır.

### Əvvəlki ölçmə

Ölçüldü (yerli, 2155 hesablı baza):

| Hissə | Ölçü |
|---|---:|
| `abtr_users` | 606.2 KB |
| `abtr_admin.adminUsers` (eyni siyahı) | 606.2 KB |
| **Admin sorğusunun cəmi** | **1343.4 KB** |
| Təkrarlanan hissə | **45%** |

Səbəb: Admin paneli siyahını İKİ müstəqil yerdən oxuyur —
`_accounts()` → `abtr_users`, `state.adminUsers` → `abtr_admin.adminUsers`.
Server hər ikisini doldurmalı olur.

Miqyas: istifadəçi başına **282 bayt**. 10 000 istifadəçidə admin hər
`/api/state` sorğusunda **~5.6 MB** alacaq.

**Tələbə və müəllim təsirlənmir** — onlara siyahı ümumiyyətlə bu həcmdə
getmir (2155 hesabda tələbə 11.6 KB, müəllim 31.5 KB).

Düzəliş mümkündür: server `adminUsers`-i boş göndərər, `abtr-backend.js`
körpüsü isə onu `abtr_users`-dən doldurar — panel dəyişmir. Amma bu,
körpünün ƏN İSTİ yolunda (boot hidrasiyası + hər refresh) çoxnöqtəli
dəyişiklikdir və səhv olsa adminin bütün paneli boş qalar.

Aid olduğu hesab sayı 1–2 olduğuna görə **özüm etmədim**. İstifadəçi
sayı bir neçə minə çatanda etməyə dəyər — o vaxt deyin, edim.

Qeyd: bununla bağlı REAL nasazlıq artıq düzəldilib — təzə quraşdırmada
adminin siyahısı tamamilə boş qalırdı (commit `cdbebba`).

## 10. ✅ HƏLL OLUNDU — Müəllim qeydiyyatı özünəxidmətdir — cavab açarı ilə birlikdə

> **Qərarınız (16.09.2026):** qeydiyyat avtomatik müəllim rolu verməsin; hesab
> təsdiqsiz qalsın və müəllim panelinə girə bilməsin. Admin «E-poçt təsdiqi»
> ekranından yoxlayıb rolu ÖZÜ versin — mövcud ekrana bir düymə əlavə olunsun,
> yeni ekran yaradılmasın, dizayn dəyişməsin. Tələbə qeydiyyatı olduğu kimi
> qalsın. Rol yalnız server tərəfdə admin əməliyyatı ilə verilsin; domen
> qoşulanda və ya e-poçt təsdiqlənəndə müəllim AVTOMATİK aktivləşməsin.
>
> **Edildi:**
>
> * `auth.register` artıq rolu client-dən ALMIR — hesab həmişə `student`
>   yaranır, müəllim istəyi `requestedRole:'teacher'` kimi yalnız qeyd olunur.
>   Müəllim kodu da qeydiyyatda verilmir.
> * Yeni marşrut **`POST /api/admin/set-role`** (yalnız admin): `teacher`/`student`
>   qəbul edir, `admin` verə BİLMİR, admin hesabının rolunu dəyişmir, rol
>   veriləndə müəllim kodunu yaradır, **açıq sessiyaları bağlayır** (köhnə
>   səlahiyyət qalmasın), baza yazısı alınmasa `503` qaytarır və audit
>   jurnalına yazılır.
> * `/api/admin/pending` indi müəllimlik istəyən hesabı e-poçtu təsdiqlənsə də
>   siyahıda saxlayır — yoxsa admin rolu verməyə yer tapa bilməzdi.
> * Admin panelinin **mövcud «E-poçt təsdiqi» ekranında** sətir «Müəllim istəyi»
>   etiketi alır; «Təsdiqlə» yalnız e-poçtu təsdiqlənməmişdə, yeni **«Müəllim et»**
>   düyməsi isə yalnız istəyi olan sətirdə görünür və təsdiq soruşur. Yeni ekran
>   yaradılmadı.
>
> **Canlı yoxlandı (audit serveri, QA hesabı):** qeydiyyat → rol `student`,
> istək qeyd olundu; təsdiqsiz giriş bağlı (`email_not_verified`); **e-poçt
> təsdiqindən sonra da rol `student` qaldı**; admin düyməsi rolu və kodu verdi;
> rol dəyişəndə köhnə sessiya bağlandı; müəllim özünə admin rolu verə bilmədi
> (403). QA hesabı sonda tələbəyə qaytarıldı.
>
> **Test:** `server/rolegate.test.js` (23 yoxlama). `server/test.js`-in müəllim
> yaradan 4 yeri yeni axına keçirildi — gözləntilər azaldılmadı, əksinə
> «qeydiyyat rol vermir» yoxlaması əlavə olundu.
>
> **Qeyd:** artıq müəllim olan mövcud hesablara toxunulmadı.

### Əvvəlki qeyd

Ölçüldü: müəllim hesabı `/api/state` ilə **admin sual bankının 363 sualını
DÜZGÜN CAVABLARI ilə birlikdə** alır. Tələbəyə sızma yoxdur (663 sual
obyekti yoxlanıldı — bir dənə də cavab getmir), qonağa heç nə getmir.

Müəllimin cavabları görməsi **düzgündür**: o, sual yazır və özü də imtahan
verə bilir (panelin «İmtahan ver» bölməsi cavabları birbaşa state-dən
oxuyur — tələbədəki `examkey` axınını işlətmir).

Problem başqa yerdədir: **müəllim hesabı özünəxidmətdir.** İstənilən adam
qeydiyyatdan keçib, e-poçtunu təsdiqləyib müəllim kimi girə və bütün
cavab açarını götürə bilər.

Admin panelində məhz bunun üçün açar var — «Müəllim təsdiqi tələb olunur»,
üstəlik **defolt AÇIQ görünür**. Amma server onu heç oxumurdu (bax 11-ci
bənd). Yəni admin təsdiq tələb olunduğunu sanırdı.

Variantlar:

1. **Müəllim təsdiqini real et** — yeni müəllim hesabı `pending` olsun,
   admin təsdiqləyənə qədər tələbə səviyyəsində məlumat alsın. Bu, təsdiq
   axını (siyahı + düymə) tələb edir, yəni Admin panelinə YENİ ekran
   deməkdir — dizayn dondurulduğuna görə özüm etmədim.
2. **Müəllimə də açarı verməmək** — o zaman müəllimin öz «İmtahan ver»
   funksiyası sınır (bal 0 çıxar), çünki o, tələbədəki açar axınını
   işlətmir.
3. Toxunma — müəllim hesablarına etibar edilir.

## 11. ✅ HƏLL OLUNDU — Admin panelindəki platforma açarları «yalan danışırdı»

> **Qərarlarınız (16.09.2026):**
> «Müəllim təsdiqi tələb olunur» → **daimi açıq göstərilsin**;
> «E-poçt bildirişləri» → **indi real edilsin**.
>
> **Edildi — «Müəllim təsdiqi tələb olunur»:** açar artıq söndürülə bilmir və
> izahı dəqiqləşdi: «Həmişə qüvvədədir — müəllim rolunu yalnız admin verir».
> Bu, yalan vədi aradan qaldırır: 10-cu qərardan sonra qeydiyyat rol vermir,
> ona görə açarın söndürülməsi onsuz da heç nəyi dəyişməzdi. Ekranın quruluşu
> dəyişmədi, yalnız həmin sətir.
>
> **Edildi — «E-poçt bildirişləri»:** serverdə oxunan real bayraq oldu
> (`notifyAllowed()` → `platformSet().notifEmail !== false`) və admin
> `/api/health` cavabında bütün açarların SERVERDƏKİ həqiqi vəziyyəti görünür
> (`platform: { regOpen, maintenance, tApprove:'always', notifEmail }`).
>
> **Dürüst qeyd — bu açar bu gün heç bir məktubu kəsmir.** Kodu yoxladım:
> sistemdə bildiriş məktubu axını YOXDUR. `mailer` yalnız iki TRANZAKSİYA
> məktubu göndərir — hesab təsdiqi və parol bərpası — və onlar bu açardan
> **qəsdən** asılı deyil: açar söndürüləndə həmin məktublar da kəsilsəydi,
> istifadəçi nə qeydiyyatı tamamlaya, nə də parolunu bərpa edə bilərdi.
> Yəni açar indi konfiqurasiya kimi realdır; ilk bildiriş məktubu yazılanda
> onun qarşısında məhz bu yoxlama duracaq.
>
> **Test:** `server/platformflags.test.js` (14 yoxlama) — bayrağın oxunduğunu,
> health-də göründüyünü, tranzaksiya məktublarının açardan ASILI OLMADIĞINI və
> tApprove sətrinin kilidli olduğunu qeydə alır.

### Əvvəlki qeyd

Dörd açar var idi və **heç biri** server tərəfindən oxunmurdu:

| Açar | Vəziyyət |
|---|---|
| «Qeydiyyat açıq» | **DÜZƏLDİLDİ** — indi söndürüləndə qeydiyyat 403 verir |
| «Texniki fasilə rejimi» | **DÜZƏLDİLDİ** — indi API 503 verir, admin istisnadır |
| «Müəllim təsdiqi tələb olunur» | **DÜZƏLDİLDİ** — kilidləndi, həmişə qüvvədədir |
| «E-poçt bildirişləri» | **DÜZƏLDİLDİ** — serverdə oxunur, health-də görünür |

İlk ikisi əvvəl düzəldilmişdi, çünki mənaları birmənalıdır və admin onları
geri qaytara bilir. Qalan ikisi 16.09.2026-da yuxarıdakı qərarla bağlandı.

## 12. ⏸ QƏRAR VERİLDİ — TOXUNULMUR: köhnə 28 nəticənin balı

> **Qərarınız (16.09.2026):** toxunma, yalnız hesabat qalsın.

Paket imtahanlarında cavab açarı tətbiq olunmurdu və hər qapalı sualın
düzgün cavabı **A** sayılırdı (8-ci bənd). Bu, canlı bazadakı **28**
nəticəyə təsir edib: yenidən hesablamada **27-si dəyişir**, orta bal
**14.6 → 8.6** düşür.

**Bazada heç nə dəyişdirilmədi.** Səbəb: balı sonradan aşağı salmaq
tələbəyə izahı çətin dəyişiklikdir və həmin imtahanlar artıq keçmişdə
qalıb. Yeni imtahanlar onsuz da düzgün hesablanır (server tərəfində
qiymətləndirmə, `verified:true`).

Hesabat: `audit/regrade-report.md` — **repoya salınmır**, çünki real
tələbə adlarını saxlayır (`.gitignore`-a əlavə olundu). Fayl yalnız
yerli maşındadır; lazım olsa oradan baxa bilərsiniz.

## 13. ⏸ QƏRAR VERİLDİ — AÇIQ QALIR: sessiyasız təhvillər

> **Qərarınız (16.09.2026):** hələ açıq qalsın (keçid dövrü).

İmtahan sessiyası açılmadan göndərilən nəticə hələ də qəbul olunur, amma
`verified:false` kimi işarələnir və **balı yenə server hesablayır** —
client-in göndərdiyi sayğaclar qəbul edilmir (8-ci bənd).

Səbəb: köhnə səhifəsi açıq qalmış tələbənin imtahanı itməsin. Qapını
bağlamaq (sessiyasız təhvili rədd etmək) bir sətirlik dəyişiklikdir;
domen qoşulub panellər yeniləndikdən sonra buna qayıtmaq olar.

## 14. ✅ HƏLL OLUNDU — «Data ehtiyatı» kartı brauzerlə işləyirdi, serverlə yox

> **Qərarınız (16.09.2026):** «Düymələri dürüst et».
>
> **Edildi (`cc942ae`):** idxal artıq `AbtrDB` ilə yazır (icazəli açarlar serverə
> çatır), sıfırlama server rejimində nəyi silib-silmədiyini açıq deyir, ixrac isə
> `AbtrBackend.keys()` ilə keşdən yığılır — əvvəl `localStorage`-dan yığırdı və
> demək olar boş fayl verirdi. Sayğaclar və status sətri də artıq serverdəki
> həqiqəti göstərir. Test: `server/databackup.test.js` (18 yoxlama).

Admin → Platforma → «Data ehtiyatı» blokunda üç düymə var. Server rejimində
(canlı sayt Supabase ilə işləyir) onların davranışı belədir:

| Düymə | Nə vəd edir | Faktiki davranış |
|---|---|---|
| **Data ixrac et** | «Bütün platforma datasını fayla köçür» | **DEMƏK OLAR BOŞ FAYL** — `localStorage`-dan yığırdı; server rejimində orada yalnız bu brauzerin yazdığı açarlar olur |
| **Data idxal et** | Faylı geri qaytarır | **SƏSSİZ İTİR** — `localStorage.setItem` ilə BİRBAŞA yazır, `AbtrDB`-dən keçmir, yəni serverə getmir; səhifə yenilənəndə server snapshot-ı üzərinə yazır. Panel isə «İdxal tamamlandı» deyir |
| **Statistikanı sıfırla** | Nəticələri, tapşırıq/ev tapşırığı vəziyyətini sıfırlayır | **SƏSSİZ UĞURSUZ** — `abtr_results` `server_only` olduğuna görə server yazını rədd edir; yerli açarlar silinsə də növbəti yenilənmədə serverdən qayıdır. Panel yenə də şərtsiz «Statistika sıfırlandı» yazır |

Serverdə bu üç əməliyyat üçün **endpoint yoxdur**.

> **⚠️ Öz səhvimi düzəldirəm (eyni gün):** bu bəndi ilk yazanda «Data ixrac et
> İŞLƏYİR» demişdim — `AbtrDB` yazıları `localStorage`-a güzgülədiyinə görə
> faylın real dataya yaxın olduğunu düşünmüşdüm. **Səhv idi.** Brauzerdə
> ölçdüm: server rejimində `localStorage`-da cəmi **9 açar** var və
> `abtr_users` ilə `abtr_results` orada **ümumiyyətlə yoxdur** (güzgü yalnız
> HƏMİN BRAUZERİN yazdığı açarları saxlayır), `AbtrDB` keşində isə **1083 KB**
> data var (`abtr_results` 381 KB, `abtr_users` 157 KB). Yəni ixrac server
> rejimində demək olar boş fayl verirdi. Eyni səbəbdən kartdakı sayğaclar da
> «0 istifadəçi · 0 imtahan nəticəsi» göstərirdi.
>
> **Düzəldildi:** ixrac və sayğaclar artıq `AbtrDB` keşindən oxuyur (körpüyə
> `AbtrBackend.keys()` əlavə olundu — `diag()` bunun üçün yaramır, çünki o,
> diaqnostika məqsədlidir və siyahını 12 açarla kəsir), istifadəçi sayı isə
> tək mənbədən (`abtr_users`) gəlir. Status sətri də server rejimində artıq
> «Data bu brauzerdə saxlanılır» demir.

Variantlar:

1. **İdxal/sıfırlama düymələrini dürüst et** — server endpointi olmadığına görə
   onlar server rejimində «bu brauzerdə işləyir» kimi işarələnsin və uğursuz
   yazıda «alınmadı» desin (yalan mesaj aradan qalxsın). Kod dəyişikliyi kiçikdir,
   dizayn dəyişmir.
2. **Serverdə real idxal/sıfırlama qur** — admin endpointi + ehtiyat nüsxə.
   Güclü, amma DATA SİLƏN əməliyyatdır: səhv basılsa canlı nəticələr gedir.
   Ona görə öz başıma etmirəm.
3. **Toxunma** — düymələr olduğu kimi qalır.

## 15. ✅ HƏLL OLUNDU — «Hesabatı göndər» heç nə göndərmirdi, amma «valideyn aldı» yazırdı

> **Qərarınız (17.09.2026):** mətni dürüst et.
>
> **Edildi (hər üç panel, dizayn dəyişmir):**
>
> * düymə artıq REAL iş görür — hesabatın mətnini **panoya kopyalayır**
>   (başlıq, tələbə/qrup, kanal, ünvan və tarix sətirləri),
>   etiketi isə «Hesabatı göndər» yerinə **«Hesabatı hazırla»** oldu;
> * yaşıl qutu artıq valideynin aldığını İDDİA ETMİR: «Hesabat hazırlandı və
>   panoya köçürüldü — seçdiyiniz kanalla özünüz göndərə bilərsiniz.»
>   Pano icazəsi olmasa: «…panoya köçürülmədi — mətni əl ilə seçib kopyalayın.»;
> * kanal seçimi (SMS / E-mail) QALIR — müəllim hansı yolla özü göndərəcəyini seçir.
> * kartın başlığı da dürüstləşdi: «Valideynə hesabat göndər / Ən güncəl hesabatı
>   SMS və ya e-mail ilə göndər» → «Valideyn üçün hesabat / Hesabatı hazırlayın və
>   seçdiyiniz kanalla özünüz göndərin»;
> * yolüstü KÖHNƏ QÜSUR tapıldı və düzəldildi: Student və Admin panellərində
>   düymə ilə təsdiq qutusu EYNİ `rpSent` bayrağına bağlı idi və `rpNotSent`
>   renderVals-da ümumiyyətlə verilmirdi — yəni ikisi eyni anda görünüb
>   gizlənirdi (Teacher-də düzgün idi). İndi hər üç panel eyni məntiqlə işləyir.
>
> **Test:** `server/reportsend.test.js` (44 yoxlama) — həm yalan vədin
> qayıtmamasını, həm də serverdə SMS/hesabat göndərən yolun olmadığını qeydə alır.
>
> **Qalan iş (sizin qərarınız):** real göndərmə üçün SMS provayderi və e-poçt
> domeni lazımdır (5-ci bənd). O qurulanda bu düymə həqiqi göndərməyə keçirilə bilər.

### Əvvəlki qeyd

Müəllim panelində **Hesabatlar** ekranı (`isTeacher → tIsReports`; eyni blok hər
üç panelin müəllim ekranındadır, yəni müəllim və admin görür):

* kanal seçimi: **«SMS (nömrə)»** və **«E-mail»**;
* xülasə sətri: «Tək tələbə • SMS • Hesabat»;
* düymə: **«Hesabatı göndər»**;
* klikdən sonra yaşıl qutu: **«Hesabat göndərildi! Valideyn ən güncəl hesabatı aldı.»**

Faktiki davranış (`sendReport`, hər üç paneldə eyni):

```js
sendReport = () => {
  if (!(this.state.rpContact||'').trim()) return;
  this.setState({ rpSent:true });
  clearTimeout(this._rpT); this._rpT = setTimeout(()=>this.setState({ rpSent:false, rpContact:'' }), 3500);
};
```

Yəni yalnız 3.5 saniyəlik bayraq qalxır. **Heç nə göndərilmir:**

* serverdə SMS göndərən kod **ümumiyyətlə yoxdur** (`server/` üzrə axtarış: 0 nəticə);
* `mailer` yalnız iki tranzaksiya məktubu göndərir (hesab təsdiqi, parol bərpası);
* canlıda e-poçt provayderi belə qoşulmayıb (`/api/health` → `mail: "none"`).

Bu, indiyə qədərki «düymə yalan danışır» hallarının ən kəskinidir, çünki mətn
**üçüncü şəxsin — valideynin — hesabatı aldığını** iddia edir. Müəllim buna
inanıb valideynlə əlaqə saxlamaya bilər.

Variantlar:

1. **Mətni dürüst et (ən kiçik dəyişiklik)** — düymə hesabatı hazırlayıb
   nüsxələyir/endirir, yaşıl qutu isə «göndərildi» əvəzinə nə olduğunu deyir.
   Göndərmə infrastrukturu tələb olunmur.
2. **Real göndərmə qur** — SMS provayderi + e-poçt domeni (5-ci bənd) lazımdır;
   xarici xidmət və xərc deməkdir.
3. **Bloku gizlət** — göndərmə mümkün olana qədər ekrandan çıxarılsın (dizayn dəyişikliyi).
4. **Toxunma.**

## 16. ✅ HƏLL OLUNDU — «Müəllimə göndər» reportu müəllimə çatmırdı

Tələbə imtahan və ya ev tapşırığı sualında «Müəllimə göndər» basanda ekranda
yazılır: **«Göndərildi ✓ — müəllimin bildirişlər bölməsində görünəcək»**
(həmçinin «Müəlliminizə göndəriləcək» və «Bildirildi ✓ — göndərildi»).

**Canlı ölçüldü** (audit serveri, QA hesabları ilə, real istifadəçiyə toxunmadan):

| Addım | Nəticə |
|---|---|
| Tələbə qeyd yazdı | `applied: ["abtr_qReports"]`, rədd yoxdur |
| **Müəllimin dilimi** | **0 qeyd — görünmürdü** |
| Adminin dilimi | 1 qeyd — görünürdü |

**Kök səbəb:** `server/readscope.js`-də `abtr_qReports` üçün yalnız
`ownReports` vardı — o, qeydi **sahibinə** (`r.by === email`) qaytarır.
Müəllim isə qeydin sahibi deyil, **ünvanıdır**. Müəllim panelinin «Sual
reportları» ekranı (qeydin `target` sahəsi və müəllim kodu üzrə süzgəc)
həmin qeydləri heç vaxt almırdı — yəni tələbəyə verilən vəd yerinə yetmirdi.

**Düzəldildi:** yeni `teacherReports` köməkçisi — müəllim öz qeydlərinə əlavə
olaraq **özünə ünvanlanmış** qeydləri alır. Meyar panelin öz süzgəci ilə
eynidir: qeyd müəllimə ünvanlanıb və (qeyddəki kod müəllimin kodudur, yaxud
kod yoxdursa göndərən onun **öz tələbəsidir**). Beləliklə yad tələbənin kodsuz
qeydi və yad müəllimin kodu ilə qeyd sızmır. **Admin davranışı dəyişmir**
(o, hamısını görür), tələbə isə yalnız öz qeydlərini görür.

**Test:** `server/qreports.test.js` (14 yoxlama) — həm çatdırılmanı, həm də
sızma olmamasını qeydə alır.

## 17. ✅ HƏLL OLUNDU — MƏXFİLİK: dəstək yazışmaları hər kəsə gedirdi

`abtr_supportThreads` ortaq siyahıdır və hər sətir bir istifadəçinin dəstək
yazışmasıdır: **id = e-poçt**, içində ad, qrup və **bütün mesaj mətni**.

`server/readscope.js`-də bu açar üçün dilim **ümumiyyətlə yox idi** —
`default: out[key] = snap[key]` ilə tam siyahı hər kəsə gedirdi.

**Canlı ölçüldü** (audit serveri, QA hesabları, real istifadəçiyə toxunmadan):

| Kim | Nəticə |
|---|---|
| Tələbə A (sahibi) | öz yazışmasını görür — 49 sətir |
| **Tələbə B (yad)** | **görür və mesajın MƏTNİNİ oxuyur** — eyni 49 sətir |
| **Müəllim** | **görür** — eyni 49 sətir |

Yəni istənilən tələbə bütün istifadəçilərin dəstək müraciətlərini (ad,
e-poçt, qrup və yazışmanın tam mətni) oxuya bilirdi.

**Düzəldildi:** yeni `ownThreads` dilimi — tələbə və müəllim **yalnız öz**
yazışmasını alır, **admin hamısını** (dəstək növbəsi işləməlidir), qonaq heç nə.

**Yazı tərəfi sınmadı:** `mergelist.merge` qeyri-admin yazıda yalnız öz
sətrini dəyişməyə/silməyə icazə verir, başqasının sətri serverdəki nüsxədən
qorunur — yəni tək sətir alan panel qalanını silmir. Canlı yoxlandı: müəllim
boş massiv göndərdi, yad sətirlər yerində qaldı.

**Yolüstü:** `server/test.js`-dəki «müəllim başqasının yazışmasını silə
bilmir» yoxlaması müəllimin öz diliminə baxırdı; indi məxfilik səbəbindən o,
boş görünür. Ölçü **admin dilimi** ilə aparılan formaya keçirildi — gözlənti
azaldılmadı, dəqiqləşdirildi.

**Test:** `server/support.test.js` (13 yoxlama) + `audit/sweep18-support.js`
(canlı, 9 yoxlama).

## 18. ✅ HƏLL OLUNDU (qismən) — tələbəyə hər sorğuda BÜTÜN nəticələr gedir (yük)

> **Qərarınız (17.09.2026):** «PEER_FIELDS-i nazikləşdir».
>
> **Edildi:** yad (peer) sətirlərdən panellərin OXUMADIĞI sahələr çıxarıldı —
> `verified` (yalnız serverdə işlənir), `dimMax`, `answered`, `secs`, `stage`
> (hər üç paneldə **sıfır istinad**; iki müstəqil tarama və mənbə oxuması ilə
> təsdiqləndi).
>
> **Saxlanıldı:** `name`, `dim`, `date`, `group`, `role`, `subjects`, `pkg`,
> `pkgId`, `total`, `correct`, `wrong` — liderlik cədvəli (`_lbBoard`), reytinq
> histoqramı (`_rankHist`, `_lvPeerBetter`), fənn cədvəli (`_lbSubjBoard`) və
> statistika kartları məhz bunlardan qurulur. `total` ümumi 95 istinada malik
> olduğuna görə riskə görə toxunulmadı.
>
> **Ölçüldü (audit bazası, tələbə dilimi) — CANLI sorğu ilə:**
> yad hissə **122.0 KB → 94.1 KB** (23% qənaət), `abtr_results` **364.2 KB →
> 336.3 KB**, bütün `/api/state` cavabı **539.6 KB → 511.7 KB** (94 ms).
> Yad sətirdə qalan sahələr: `correct, date, dim, group, pkg, pkgId, role,
> subjects, total, user, wrong` — çıxarılanların heç biri qayıtmayıb.
> (Quru hesablama 89.6 KB vermişdi; sənəddə ÖLÇÜLMÜŞ dəyər saxlanılır.)
>
> **Müəllim və admin təsirlənmir** — onlar `teacherResults` / tam snapshot ilə
> sətirləri olduğu kimi alır; məxfilik də dəyişmir (psevdonim, cavab jurnalının
> və mövzu təhlilinin olmaması qalır).
>
> **Test:** `server/peerfields.test.js` (23 yoxlama) — həm çıxarılanların geri
> qayıtmamasını, həm də saxlanılanların təsadüfən silinməməsini qoruyur.
>
> **AÇIQ QALAN:** bu, yalnız 9% qənaətdir. Əsas həcm öz sətirlərdən gəlir və
> istifadəçi sayı artdıqca `abtr_results` böyüməyə davam edəcək. Növbəti addım
> (sizin qərarınız) — server tərəfdə aqreqat endpoint və ya tarix pəncərəsi.
> Qərar üçün canlı bazadakı real nəticə sayı lazımdır: Admin → Platforma →
> «Data ehtiyatı» kartındakı sayğac (bu gün düzəldildi) onu göstərir.


**Bu, məxfilik məsələsi DEYİL** — yad sətirlərin kimliyi bağlıdır: canlı
ölçdüm, 422 yad sətrin `user` dəyərlərinin hamısı psevdonimdir
(`Tələbə b7fad6` formasında, 138 fərqli), **e-poçt formasında sıfır dəyər**;
ad, cavab jurnalı və mövzu təhlili silinir. Qonağa isə heç nə getmir.

Məsələ **həcmdədir**. Audit bazasında ölçüldü (tələbə hesabı ilə):

| Göstərici | Dəyər |
|---|---|
| `/api/state` cavabı | **539.6 KB**, 83 ms, 14 açar |
| `abtr_results` | **364.2 KB** — 1076 sətir |
| Yad sətirlər | 422 (39%) |
| Sətir başına | ~347 bayt |

Bu tempi saxlasaq, **10 000 nəticədə tək bu açar ~3.3 MB** olur və hər
`/api/state` sorğusunda təkrar gedir.

**Niyə sadə düzəliş deyil:** panel yad sətirləri təkcə saymır —

* qrup/platforma reytinqi və histoqram: `_rankHist`, `_lvPeerBetter`;
* iştirakçı sayı: `new Set(res.map(r => r.user))` — psevdonim məhz buna görə lazımdır;
* qrup ortalaması: `peers.reduce(...) / peers.length`;
* liderlik cədvəli: ad + orta bal + imtahan sayı (`_lbBoard`);
* **fənn üzrə cədvəl**: hər sətrin `subjects[fən]` sahəsi (`_lbSubjBoard`).

Yəni «yalnız aqreqat göndərək» demək cədvəlləri sındırır.

**Variantlar:**

1. **Server tərəfdə aqreqat endpoint** (`/api/leaderboard`) — reytinq, qrup
   ortalaması və fənn cədvəli serverdə hesablanıb hazır göndərilir; `abtr_results`
   isə yalnız ÖZ sətirlərini daşıyır. Ən böyük qazanc (39% → 0 yad sətir),
   amma panelin liderlik hissəsi yeni mənbəyə keçirilməlidir.
2. **Yad sətirləri nazikləşdirmək** — `PEER_FIELDS`-dən `pkg`, `pkgId`, `secs`,
   `answered`, `verified` kimi cədvəllərdə işlənməyən sahələri çıxarmaq.
   Kiçik dəyişiklik, təxminən 30-40% qənaət, dizayn toxunulmur.
3. **Tarix pəncərəsi** — liderlik onsuz da «bu ay» deyir; yad sətirlərin yalnız
   son 30 günü göndərilsin.
4. **Toxunma** — real istifadəçi sayı azdırsa, hələ problem deyil.

**Qərar üçün lazım olan rəqəm məndə yoxdur:** audit bazasındakı 1076 nəticə
süpürgələrin yaratdığı QA datası ilə şişib. Canlı bazadakı real say Admin →
Platforma → «Data ehtiyatı» kartında görünür (həmin sayğac bu gün düzəldildi).

## 19. ✅ YOXLANILDI — TƏMİZ ÇIXDI: yazı icazələri və ortaq siyahı qoruması

16, 17 və 18-ci tapıntıların hamısı **oxu** dilimində idi. Yazı tərəfini də
sistemli yoxladım — yeni tapıntı **yoxdur**, amma nəticəni qeydə alıram ki,
eyni iş təkrar edilməsin.

Yazı üç qatla qorunur və hər üçü **canlı serverdə** ölçüldü:

| Qat | Yoxlama | Nəticə |
|---|---|---|
| `keys.canWrite(key, role)` | tələbə admin açarlarına (`abtr_qbank`, `abtr_users`, `abtr_moderation`) yazmağa cəhd etdi | rədd — `applied: []` |
| `perUser && !me` | qonaq `abtr_theme` və `abtr_user_student` yazmağa cəhd etdi | rədd — `auth_required` |
| `mergelist.merge` | tələbə boş massiv göndərib ortaq siyahıları silməyə cəhd etdi | yad sətirlər **qorundu** (`abtr_qReports`, `abtr_regs`, `abtr_supportThreads`) |

Yolüstü aydınlaşdırdım: `canWrite` matrisində qonaq üçün «bəli» görünən
açarlar (`abtr_theme`, `abtr_examPaused`, `abtr_user_*` və s.) **yanlış
həyəcandır** — o, yalnız açar/rol səviyyəsində danışır, sorğu səviyyəsində
isə sessiyasız yazı `auth_required` ilə rədd olunur (`server.js:611`).

**Süpürgə:** `audit/sweep19-write.js` — bu üç qatı hər qaçışda yoxlayır, ona
görə gələcəkdə `canWrite`-a yeni açar əlavə olunsa və ya `mergelist` qaydası
zəifləsə, dərhal görünəcək. Sınaq datası `qa_w19_` prefiksi ilə yaranır və
süpürgənin sonunda admin hesabı ilə təmizlənir.

## 20. ✅ HƏLL OLUNDU — audio yükləmədə məzmun yoxlaması yox idi

Fayl yükləmə yolu ümumilikdə möhkəmdir: qonaq və tələbə yükləyə bilmir
(401/403), SVG qəsdən qadağandır, 8 MB hədd, bir sorğuda ən çox 20 fayl,
sürət həddi, `resolve()` yalnız `[a-f0-9]{32}.uzantı` formasını qəbul edir
(yol keçidi bağlıdır). Şəkil tipləri üçün magic-byte yoxlaması da vardı.

**Boşluq:** `sniffOk` audio tipləri üçün şərtsiz `return true` edirdi.
**Canlı ölçüldü** (audit serveri, QA müəllim hesabı):
`audio/mpeg` adı ilə göndərilən **HTML məzmun qəbul olundu** və
`/uploads/...mp3` ünvanında kimliksiz oxunurdu.

**Zərər MƏHDUD idi** — cavab başlıqları xam HTTP ilə ölçüldü:
`Content-Type: audio/mpeg` + `X-Content-Type-Options: nosniff`
(həm yerli serverdə, həm canlı Vercel cavabında). Yəni brauzer faylı HTML
kimi **icra etmir** — saxlanan XSS deyil. Problem odur ki, server `.mp3`
adı altında istənilən baytı qəbul edib diskdə saxlayırdı.

**Düzəldildi:** hər audio tipi öz imzası ilə yoxlanılır — `mp3` (ID3 teqi
və ya frame sync), `wav` (RIFF/WAVE), `ogg` (OggS), `m4a` (ftyp),
`weba` (Matroska). Siyahıda olmayan tip üçün `sniffOk` artıq `false`
qaytarır (əvvəl `true` idi).

**Yolüstü:** `audit/sweep11-upload.js` yalan tipli məzmunu yalnız
şəkil/HTML/PDF üçün sınayırdı — **audio istinadı sıfır idi**, ona görə bu
hal süpürgədən kənarda qalmışdı. İndi həm saxta audio (5 tip) rədd olunur,
həm də **düzgün imzalı audio qəbul olunur** (qanuni yükləmə sınmasın deyə
ayrıca yoxlanılır).

**CSP qeydi:** yüklənmiş fayl cavabında CSP yoxdur — bu, **qəsdəndir**:
`securityHeaders(isHtml)` CSP-ni yalnız HTML üçün qoşur, `nosniff` isə hər
cavabda var. Şəkil/audio üçün CSP mənasızdır.

**Test:** `server/uploadsniff.test.js` (17 yoxlama) + `audit/sweep11-upload.js`
(canlı).

## 21. ✅ EDİLDİ — sual bankı ZIP paketlərindən yenidən quruldu

**İstifadəçi təsdiqi ilə** (bank + köhnə qalıqlar silinsin, İnformatika üçün
`inf` kodu açılsın, şəkillər yüklənsin, paketlər avtomatik qurulsun).

**Arxitektura tapıntısı:** suallar üçün SQL cədvəli YOXDUR — bank
`abtr_state`-də `abtr_qbank` açarının JSON massividir. Ona görə tapşırıqdakı
«FK sırası ilə sil, sequence sıfırla» burada tətbiq olunmur; ekvivalenti
həmin açarın dəyərini əvəz etməkdir. Hesablar, sessiyalar, nəticələr,
abunəliklər və maliyyə açarlarına toxunulmadı.

**Skript:** `server/import-qbank.js` — ehtiyat nüsxə → əvəzetmə → import →
şəkillər Storage-ə → bank və paketlər BİR `saveState` sorğusunda.
Bayraqlar: `--dry-run`, `--no-wipe`, `--dir`.

**Dry-run İKİ həqiqi qüsur tutdu (yazmadan əvvəl):**
1. Unikallıq açarı «paket + fənn + nömrə» idi. Test kitabçasında hər testin
   nömrələri 1–20 təkrarlandığı üçün 550 sualdan **80-i səssizcə atılırdı**
   (470 idxal olunurdu). Açara test başlığı əlavə edildi.
2. `'İ'.toLowerCase()` adi `i` vermir — `i` + U+0307 verir. Fənn adı böyük
   hərflə yazılsaydı cədvəldə tapılmayıb suallar atılacaqdı. Normalizasiya
   əlavə edildi.

**Nəticə (canlı, geri oxunub):** 355 → **550 sual** (chem 310, math/phys/
inf/bio 60), 90 şəkil public vedrədə (`200 image/png`), 450 sual açarsız →
`noKey` işarəsi, 39 `note` ayrıca sahədə, 20 paket — **heç biri dərc
olunmayıb**. Ehtiyat nüsxə: `backups/backup_<tarix>.json` (git-ə düşmür).

**Dürüst məhdudiyyət:** tam çoxmərhələli tranzaksiya bu arxitekturada yoxdur.
Şəkillər yazmadan əvvəl yüklənir; yazma uğursuz olsaydı bank köhnə halında
qalacaqdı, şəkillər isə istinadsız. PDF-lər idxal edilmədi (yükləmə modulu
PDF qəbul etmir).

**Test:** `server/importqbank.test.js` (34 yoxlama).

### 21a. ⚠️ MƏNİM YANLIŞ OXUNUŞUMUN DÜZƏLİŞİ

Süpürgə 9-dakı 4 uğursuzluğu istifadəçiyə **«PEER_FIELDS nazikləşməsinin
reqressiyası»** kimi təqdim etmişdim. **Bu yanlış idi.** Ölçülmüş səbəb:
`QA_PW` mühit dəyişəni təyin olunmamışdı (müəllim girişləri `401
bad_password`), üstəlik audit serveri QA hesabları olmayan **17 hesablıq
təzə baza** ilə qalxmışdı. Düzgün baza (`ABTR_AUDIT_DATA` → scratchpad,
661 hesab) və QA parolu ilə **süpürgə 9: 29 keçdi, 0 uğursuz** —
«müəllim öz tələbəsinin adını görür» və «yalnız özünü və öz tələbələrini
görür» yoxlamaları da daxil. Kodda dəyişiklik lazım olmadı.

**Dərs:** süpürgə uğursuzluğunu reqressiya elan etməzdən əvvəl (a) hansı
bazanın xidmət olunduğu, (b) girişlərin ümumiyyətlə baş tutduğu
yoxlanılmalıdır. `audit/servers.sh` artıq baza yolunu çap edir.

## 22. ✅ HƏLL OLUNDU — açarsız sualda server A variantını «düzgün» sayırdı

İdxaldan sonra bankda **450 sual cavab açarı olmadan** qaldı. Bunun
nəticələrini analiz edəndə iki qat üzə çıxdı — **hər ikisi bal qüsuru idi,
görünüş deyil.**

**1-ci qat — açarın verilməsi (`server/examkey.js`).**
`releaseKey` açar yoxdursa `correct: 0` göndərirdi: server A variantını
«düzgün cavab» kimi elan edirdi. Cavab jurnalında A yaşıl nişan alırdı,
`_recordResult` isə `(q.correct||0)` ilə müqayisə etdiyi üçün A seçən
tələbə DÜZGÜN sayılırdı. İndi `correct: null, noKey: true` gedir; panel
belə sualı qiymətləndirmir (`_noKeyQ`).

**2-ci qat — qiymətləndirmənin özü (`server/scoring.js`).**
Birinci düzəlişdən sonra yazdığım **canlı süpürgə (sweep20) hələ də
uğursuz oldu**: server `correct: 2` qaytarırdı. Səbəb `gradeOne`-da idi:
`Number(a) === Number(q.correct)` — və `Number(null) === 0`. Yəni açar
null olanda A cavabı yenə düzgün sayılırdı. Bu qat mənim idxalımdan
ƏVVƏL də mövcud idi, sadəcə bankda açarsız sual yox idi.
İndi açar rəqəm deyilsə qapalı sual qiymətləndirilmir; açıq/kodlu sualda
`ans` boşdursa da qiymətləndirmə aparılmır.

**Metod qeydi (özüm üçün dərs):** birinci düzəlişdən sonra `npm test`
272/0 keçirdi və mənbə səviyyəli yoxlamalarım da yaşıl idi — qüsuru
YALNIZ canlı süpürgə tutdu. Mənbə yoxlaması «sətir dəyişibmi» deyir,
davranışı ölçmür. İndi hər iki qat üçün MƏNTİQ testi var
(`scoring.gradeOne` birbaşa çağırılır).

**3-cü tapıntı — yoxlanılmamış nəticə görünmürdü.** Server açar çatmayanda
qiymətləndirməni aparmır və `verified: false` yazır, amma bu bayraq
`_ehLive` sətrinə düşmürdü (ölçüldü: blokda `verified` sözünün sayı 0).
İndi nəticə kartında mövcud pill üslubunda «Yoxlanılmayıb» nişanı var —
yeni ekran/element yoxdur, dizayn donmuş qalır.

**Yoxlama:** `server/nokey.test.js` (23), `audit/sweep20-nokey.js` (12,
canlı), `sweep16` 15/0 (regresiya yoxdur).

### 22a. AÇIQ QALAN — istifadəçi qərarı ilə TOXUNULMADI

Analizdə tapılan, amma istifadəçinin indilik saxlamağı seçdiyi bəndlər:

1. **Paketlərin kateqoriyası.** `MAIN_COUNTS = 22+5+3 = 30` fənn başına,
   `main` imtahanı = 3 fənn × 30 = 90 sual, tavan 400. İdxalda qurduğum
   20 paketin çoxu TƏK FƏNN, 30 sualdır, amma `part:'main'` — dərc
   olunsalar bal sistematik aşağı çıxacaq. Paketlər `published:false`
   olduğu üçün hazırda zərər yoxdur.
2. **Redaktə tələsi.** `openEditQ`-da `correct: q.correct||0` — açarsız
   sual redaktəyə açılanda A seçilmiş görünür; admin açıb saxlasa sual
   səssizcə «A» açarı alır. 450 açarı əl ilə doldurarkən real riskdir.
3. **Dərcdə yoxlama yoxdur.** `togglePublishPkg` sadəcə
   `published:!p.published` edir — açarsız/strukturca uyğunsuz paket
   xəbərdarlıqsız dərc olunur.

### 22b. Brauzerdə yoxlanıldı (nişan artıq «görüldü» sayılır)

Əvvəlki qeyddə nişanın brauzerdə GÖRÜLMƏDİYİNİ yazmışdım. İndi audit
serverində (5174, QA tələbə hesabı) hər iki dildə yoxlanıldı:

  · AZ: pill mətni «Yoxlanılmayıb», qonşuluğunda «Tamamlandı / Tək fənn»
  · RU: pill mətni «Не проверено», qonşuluğunda «Завершён / Один предмет»
  · hər iki dildə 141 nişan, BOŞ pill sayı 0 (ölü bağlama yoxdur)
  · 176 kart / 141 nişan — nişan yalnız `verified:false` sətirlərdə çıxır,
    yəni «həmişə-açıq» etiket deyil

Yolüstü tapılan və düzəldilən qüsur: nişan mətni ƏVVƏL sabit azərbaycanca
idi — rus interfeysində qonşu etiketlərin arasında yad dildə qalırdı.
İndi `notVerifiedLabel` ilə dilə uyğunlaşır (qonşu `typeLabel` ilə eyni
qayda). Test bunu kilidləyir (`server/nokey.test.js`, 26 yoxlama).
