# DAVAM EDƏN AUDİT — İKİNCİ DALĞA

**Tarix:** 13 sentyabr 2026 (birinci dalğadan sonra)
**Baza:** `1b58adf` → indiki HEAD
**Prinsip:** dizayn dondurulub; düzəliş mümkün olan yerdə YALNIZ server tərəfində.

Birinci dalğanın hesabatı `audit/FINAL-AUDIT.md`-dədir. Bu fayl ondan
sonra tapılan və bağlanan problemləri saxlayır.

---

## 1. Paralel sorğular bir-birinin yazılarını itirirdi

`store`-un bütün sorğu vəziyyəti (snapshot, gözləyən yazılar, parse keşi,
id indeksi) **modul səviyyəsində** idi — bir proses daxilində paylaşılırdı.

Təhlükəli ardıcıllıq:

1. A sorğusu `hydrate()` edir — snapshot A-nındır
2. A `await ai.complete(...)` üzərində **90 saniyəyə qədər** gözləyir
3. B sorğusu gəlir: `hydrate()` `changed`-i təmizləyir, snapshot B-nin olur
4. A oyanır və artıq **B-nin** snapshot-unu oxuyub dəyişir
5. A `settle()` edir — B-nin hələ yığılan yazılarını boşaldır
6. B bitir, `changed` boşdur → **B-nin yazıları itir**

Uzun `await` pəncərəsi olan yollar: `/api/ai/complete`, `/api/ai/analyze`,
qeydiyyat və şifrə bərpası (e-poçt), `/api/pay/start`.

**Həll:** `AsyncLocalStorage`. Hər sorğu öz kontekstində icra olunur; biznes
kodu dəyişmir, çünki o onsuz da hər şeyi `store` funksiyaları ilə oxuyur.
Snapshot üçün ayrıca `dbCtx()`: yerli fayl rejimində baza yaddaşda saxlanılıb
250 ms debounce ilə yazılır, ona görə orada izolyasiya **yoxdur** — əks halda
hər sorğu diskdən köhnə nüsxəni oxuyardı.

Yoxlama: `server/reqctx.test.js` — 12 paralel sorğu, hər biri öz sayını
saxlayır. Düzəliş geri alınanda test uğursuz olur (yoxlanıldı: 12 sorğunun
hamısı 82 görürdü).

## 2. Tələbə heç kimin çata bilmədiyi 300 balı yaza bilirdi

`verifyRecord()` **tanınmayan** `stage` üçün ehtiyat qola düşürdü: 3 fənnə
icazə, tavan 300. Halbuki **qüsursuz Buraxılış işi cəmi 277.3** verir.
Yəni `stage:'nese'` + üç uydurma fən göndərən tələbə liderlik cədvəlində
heç bir dürüst tələbənin **çata bilmədiyi** bala çıxırdı.

Ölçüldü: uydurma **300** / dürüst **277.3**.

Eyni endpoint-də daha iki problem:

* `Object.assign({}, src, …)` client-in **istənilən** sahəsini bazaya
  yazırdı (testdə 5000 simvolluq uydurma sahə qəbul olundu) — həmin məlumat
  müəllim panelinə və AI prompt-una gedir;
* liderlik cədvəli nəticələri **ada görə** qruplaşdırır, ad isə client-dən
  gəlirdi — başqasının sətrinə bal yazmaq mümkün idi.

**Həll:** tanınmayan mərhələ `400 bad_stage`; `'single'` tək fəndir (tavan
100); qeyddə yalnız tanınan sahələr; ad sessiyadan.

Əlavə: liderlikdəki `dimMax === 400` şərti I(Rİ) və III(TC) qruplarını
(tavan 350) **bütünlüklə** kənarda qoyurdu — informatika və coğrafiya
istiqamətli abituriyent sıralamada heç görünmürdü.

## 3. İmtahan vermədən nəticə göndərmək

`/api/exam/submit` balı client-in saydığı `tc` sayğaclarından hesablayır —
**real cavablardan yox**. Yəni API-yə çıxışı olan istifadəçi imtahanı
ümumiyyətlə vermədən nəticə göndərə bilirdi.

Tam həll panelin cavabları serverə göndərməsini tələb edir və dondurulmuş
imtahan axınına toxunur. Aralıq addım: təhvil **real sessiyaya** bağlandı —
sahib, vaxt, təkrar istifadə və sual sayı yoxlanılır. Sessiyasız qeyd
**rədd edilmir**, `verified: false` işarələnir (köhnə keşdəki panel
üzündən dürüst nəticə itməsin).

Brauzerdə real körpü axını ilə yoxlandı: `begin` → `lastSid` → təhvil →
serverdə `verified: true`.

## 4. Uğursuz baza yazısı «uğur» kimi qaytarılırdı

`settle()` yazı alınmasa `false` qaytarır, amma **23 çağırışdan yalnız 2-si**
onu yoxlayırdı. Qalanlar `ok: true` qaytarırdı: istifadəçi «abunəlik ləğv
olundu» görür, 2 saniyə sonra snapshot köhnə vəziyyəti geri gətirir.

`/api/earn/payout` və `/api/earn/payout/set`-də `settle()` **ümumiyyətlə**
çağırılmırdı.

İndi 9 pul/abunəlik endpoint-i yazı nəticəsini yoxlayır. Testin özü
yazılan kimi əlavə bir yoxlanmamış yer tapdı (manual ödəniş təsdiqi).

## 5. İstehsalatda təhlükəsizlik başlıqları yox idi

**Kritik detal:** Vercel-də panellər **statik** verilir — `vercel.json`
yalnız `/api/(.*)` yolunu funksiyaya yönləndirir. Yəni `server.js`-ə əlavə
etdiyim CSP istehsalatda **heç vaxt tətbiq olunmayacaqdı**.

Canlı saytda ölçüldü. Var idi: `Referrer-Policy`, `X-Content-Type-Options`,
`X-Frame-Options`, HSTS. **Yox idi:** `Content-Security-Policy`,
`Permissions-Policy`, `Cross-Origin-Opener-Policy`.

CSP həm serverə, həm `vercel.json`-a əlavə olundu. Brauzerdə dörd paneldə
sınandı: hamısı normal render olunur, xəritə iframe-i işləyir, qəsdən
sınaqda **xarici skript bloklandı** və **kənara fetch bloklandı**.

Ayrıca `/_confirm_snippets.txt` canlı saytda **200** ilə açıq idi
(məzmunu oxundu — sirr yoxdur, panelin təsdiq dialoqunun mənbə parçası).
`.vercelignore`-a əlavə edildi.

## 6. Telefonda dil dəyişmək və müəllim qeydiyyatı mümkün deyildi

Panellər yalnız masaüstü üçündür, amma **Landing telefonda açıqdır** —
qeydiyyat və giriş məhz oradan gedir.

* **375 px:** başlıqdakı «Tema», «AZ», «RU» düymələri və TikTok linki
  ekrandan kənarda qalırdı və **heç cür çatılmırdı** (sürüşdürülə bilən ata
  element yox idi). Rusdilli ziyarətçi telefonda dili **dəyişə bilmirdi**.
* **320 px:** «Müəllim kimi qeydiyyat» düyməsi kəsilirdi —
  `minmax(280px,1fr)` sütunu dar konteynerdə kiçilmir, daşır, ata kart isə
  `overflow:hidden` ilə kəsir.

Düzəlişlər görünüşü dəyişmir: başlığa `overflow-x:auto` (masaüstündə məzmun
onsuz da sığır), `minmax(min(Npx,100%),1fr)` (geniş ekranda tam eyni).
1440 px-də sütun bölgüsü və görünüş eynidir.

## 7. Kiçik düzəlişlər

* `POST /api/state` yanlış formalı gövdəyə `ok:true, applied:[], rejected:[]`
  qaytarırdı — göndərən tərəf yazının getdiyini sanırdı. İndi `400 bad_patch`.
* `hydrate()`-də hesab siyahısı sessiya sorğusunu gözləyirdi (hazırkı 13
  hesabla ölçülə bilən fərq yoxdur, struktur düzəlişidir).
* `audit/run-all.sh` fuzz süpürgəsini ən sona qoyur — fuzz brute-force
  qorumasını İP üzrə işə salırdı və sonrakı süpürgələr 429 alıb «uğursuz»
  görünürdü.

---

## QALAN RİSKLƏR (bu dalğadan sonra)

* **`loadAccounts()` miqyaslanmır.** Hər sorğuda BÜTÜN hesablar çəkilir,
  1000 sətirlik səhifələrlə. 10 000 istifadəçidə hər sorğu 10 ardıcıl
  gediş-gəliş deməkdir. Tam həll `store.accounts()` çağıranlarının hamısını
  asinxron etməyi tələb edir — reqressiya riski böyükdür.
* **Bal hələ də client sayğaclarından hesablanır** (bax 3-cü bənd) — indi
  sessiyaya bağlıdır, amma cavablar serverdə yoxlanmır.
* **Sürət məhdudiyyəti proses başınadır** — serverless-də hər nüsxə öz
  sayğacını saxlayır.
* **Çoxaddımlı əməliyyatlar tranzaksiyalı deyil.**
* **Şablon bağlanmadan əvvəl 6 uğursuz sorğu** (`<use href="{{ … }}">`) —
  görünüşə təsiri yoxdur, Vercel-də funksiya çağırışına çevrilir.
  Düzəlişi dondurulmuş markup-da onlarla yerə toxunmağı tələb edir.

Sizin qərarınız lazım olan məsələlər: `audit/QERAR-LAZIMDIR.md`.

---

# ÜÇÜNCÜ DALĞA — «bir sorğu, çoxlu yazı» sinfi

İkinci dalğanın sonunda bir naxış gözə çarpdı: **sürət məhdudiyyətləri
SORĞULARI sayır, amma bir sorğu çoxlu yazı edə bilir.** Bu prinsipə görə
bütün yazı yollarını yenidən nəzərdən keçirdim və dörd yer tapdım.

## 1. Bir anonim sorğu qeydiyyat növbəsini tamamilə məhv edirdi

Ortaq siyahılar (`abtr_regs`, `abtr_qReports`, `abtr_supportThreads`)
500 qeyd saxlayır və hədd ən köhnəni kəsir.

**Ölçüldü:** bir anonim `POST /api/state` sorğusu 600 yeni qeyd göndərdi
və 500 həqiqi qeyddən **0** qaldı.

Həll: bir yazıda ən çox **10 yeni** qeyd. İndi eyni hücumdan sonra
**490** həqiqi qeyd qalır. Admin istisnadır (moderasiya, toplu idxal).

Köhnə qorumalar yoxlandı: qonaq başqasının qeydini dəyişə/silə bilmir.

## 2. Bir hesab limitsiz baza sətri yarada bilirdi

`abtr_dashW_*` və `abtr_tdashW_*` **prefiksli** açarlardır — adları
sərbəstdir, say həddi yox idi. Hər açar 256 KB-a qədər ola bilir və
Supabase-də **ayrıca sətirdir**.

**Ölçüldü:** bir tələbə BİR sorğuda 300 uydurma açar yaratdı, hamısı
yazıldı və geri oxundu.

Qanuni istifadə hər prefiks üçün **cəmi bir** açardır
(`abtr_dashW_<öz e-poçtu>`). İki hədd qoyuldu: sorğuda 80 açar,
istifadəçidə 10 prefiksli açar. İstifadəçinin öz kanonik açarı kvotadan
azaddır — sınaqda məhz bu hal paneli sındırdı və düzəldildi.

## 3. İmtahan sessiyaları limitsiz böyüyürdü

`exam_sessions` açarı `/api/state` ilə yazılmır, server daxilindən gedir —
yəni oradakı **256 KB-lıq açar həddi ona aid deyil**.

**Ölçüldü:** bir tələbə 61 sessiya açıb açarı **681 KB**-a çatdırdı və
artmağa davam edirdi (hər sessiya 500 sual barmaq izi saxlaya bilir).

Həll: istifadəçi başına 12 sessiya, hədd aşılanda ən köhnələri atılır.
Ölçmə: 681 KB / 61 → 227 KB / 20 → ən pis hal ≈ 135 KB.
Hədd **özünü təmizləyir** — mövcud şişmiş açar növbəti `begin`-də kiçilir.

## 4. Bir tələbə gündə yüz minlərlə nəticə sətri yarada bilirdi

`/api/exam/submit` yalnız ümumi API həddinə tabe idi — **dəqiqədə 600**.
Hər təhvil `abtr_results`-da ayrıca sətirdir və 300-ə qədər cavab qeydi
saxlaya bilir (~200 KB). Yəni dəqiqədə ~120 MB.

Sessiyaya bağlama bunu bağlamır: sessiyasız təhvil keçid dövründə
**qəsdən** qəbul olunur, yoxsa köhnə keşdəki panellərin dürüst nəticələri
itərdi.

Həll: təhvilə ayrıca hədd — istifadəçi başına dəqiqədə **10**.
Ölçüldü: 25 ardıcıl təhvil → 10 qəbul, 15 × 429.

## 5. Kiçik: SSE bağlantılarına hədd

`/api/events` giriş tələb etmir və hər bağlantı uzunömürlü soketdir.
Vercel-də onsuz da 204 qaytarır, amma `npm start` ilə öz serverini
qaldıranlarda anonim axın soketləri tükədə bilərdi. 200 eyni vaxtlı
bağlantı həddi qoyuldu.

---

## Bu dalğada AYRICA tapılan funksional nasazlıq

**Təzə quraşdırmada adminin istifadəçi siyahısı boş qalırdı.**
`abtr_admin` açarı bazada yoxdursa ehtiyat qol işə düşür, o isə hər iki
rol üçün müəllim daraltmasını tətbiq edirdi. Nəticə: adminin
«İstifadəçilər» ekranı yalnız özünü göstərirdi — 2155 hesabdan 1-i.
Canlı bazada `abtr_admin` mövcud olduğuna görə orada görünmürdü.
Bu, mənim əvvəlki `publicUsers` daraltmamın yan təsiri idi.

## Ölçmələr

| Ölçmə | Nəticə |
|---|---|
| Paralel təhvil (20 / 40 / 75) | hamısı 200, sahib düzgün, qarışma yox, 41–43 ms/təhvil |
| Bazada yoxlama | 95 nəticə, 95 fərqli sahib, 0 dublikat |
| 2000 hesabda `/api/state` | qonaq 1 ms, tələbə 1 ms / 11.6 KB, müəllim 5 ms / 31.5 KB, admin 14 ms |
| UI gəzintisi | Tələbə 29, Müəllim 46, Admin 33 klik → 0 JS xətası, 0 problem |
| Əlçatanlıq | dörd səhifədə 1 problem tapıldı və düzəldildi |

---

# DÖRDÜNCÜ DALĞA — «düymə var, arxasında heç nə yoxdur»

## 1. Admin panelindəki platforma açarları yalan danışırdı

Dörd açar: «Qeydiyyat açıq», «Texniki fasilə rejimi», «Müəllim təsdiqi
tələb olunur», «E-poçt bildirişləri». **Heç biri** server tərəfindən
oxunmurdu — `server/` qovluğunda bu adlar ümumiyyətlə yox idi.

Yəni admin qeydiyyatı bağladığını sanır, halbuki yeni hesablar açılmağa
davam edir. İdarəetmə paneli yanlış vəziyyət göstərirdi.

İkisi real edildi:

| Açar | İndi nə edir |
|---|---|
| `regOpen: false` | qeydiyyat 403 `registration_closed` |
| `maintenance: true` | API 503, **admin istisnadır**, giriş açıq qalır |

Yalnız açıq-aşkar dəyər nəyisə dəyişir; açar yoxdursa davranış əvvəlki kimidir.
**Canlı bazada `admSet` ümumiyyətlə yoxdur** — yəni yerləşdirmə davranışı
dəyişmir (yoxlanıldı).

### Gizli tələ — yalnız istehsalatda görünərdi

Platforma açarları `abtr_admin.admSet`-dədir. `abtr_admin` isə **ağır
açardır** və `/api/auth/` yolunda yüklənmirdi. Yəni `regOpen` məhz
qeydiyyat endpointində **heç vaxt oxunmazdı** — və bu, yalnız Supabase
rejimində baş verərdi, yerli fayl rejimində hər şey yükləndiyi üçün
sınaqda görünməzdi.

İndi `abtr_admin` yüngül rejimdə də yüklənir. Ölçüldü: yüngül yük
32.7 KB, tam yük 299.3 KB — yəni optimallaşdırmanın əsas faydası
(`abtr_qbank` 133 KB) qalır.

## 2. İmtahana sərf olunan vaxt yoxlanılmırdı

`secs` sahəsi client-in dediyi kimi saxlanılırdı: tələbə 3 saatlıq
imtahanı `secs: 1` kimi göndərib «sürət» analitikasını və müəllimin
gördüyü şəkli saxtalaşdıra bilirdi.

İndi sessiya bəllidirsə real keçən vaxt yuxarı sərhəddir.
Ölçüldü: iddia 10800 s → yazılan **2 s**.
Aşağı sərhəd qoyulmur — tez bitirib gec göndərmək mümkündür.

## 3. Ölçüldü, amma düzəldilmədi: müəllim cavab açarını görür

Müəllim hesabı `/api/state` ilə admin bankının **363 sualını düzgün
cavabları ilə** alır. Tələbəyə sızma yoxdur (663 sual obyekti yoxlanıldı),
qonağa heç nə getmir.

Müəllimin cavabları görməsi özlüyündə düzgündür — o, sual yazır və özü də
imtahan verir. Problem **müəllim hesabının özünəxidmət olmasıdır**:
istənilən adam qeydiyyatdan keçib açarı götürə bilər. Admin panelindəki
«Müəllim təsdiqi tələb olunur» açarı məhz bunun üçündür və **defolt açıq
görünür**, amma təsdiq axını (siyahı + düymə) yoxdur — yeni ekran deməkdir,
dizayn dondurulduğuna görə özüm etmədim.
Bax `audit/QERAR-LAZIMDIR.md`, 10-cu bənd.

## Yekun vəziyyət (dörd dalğadan sonra)

| Ölçü | Nəticə |
|---|---|
| `npm test` | **711 yoxlama**, 0 uğursuz |
| Audit süpürgələri | **314**, 0 uğursuz (15 süpürgə) |
| Canlı deploy yoxlaması | **24**, 0 uğursuz |
| Canlı baza bütövlüyü | **22**, 0 uğursuz |
| Canlı bazada QA izi | **0** |
| Commit (1b58adf-dən) | **26** |

---

# BEŞİNCİ DALĞA — I mərhələ düsturunun kök səbəbi

Səhvsiz Buraxılış işi 300 yox, 277.3 alırdı. Səbəb DİM formulu yox, onun **köçürülməsi** idi:

| Fən | Orijinal dizayn / DİM | Kodda idi | Nəticə |
|---|---|---|---|
| Tədris dili | `5/2` (100/40) | `100/50` | tavan 80 |
| Riyaziyyat | `25/8` (100/32) | `100/25` | xam 25-dən sonra 100-ə kəsilir |
| Xarici dil | `100/37`, **23** qapalı | `100/37`, **22** qapalı | server 23-cü cavabı atırdı |

Səhv ilk commit-də (`1306951`) artıq var idi. Panellərin `BLOK_COUNTS`-u xarici dil üçün 23 deyirdi, yəni
imtahanı quran kod ilə balı hesablayan kod bir-birinə zidd idi.

Canlı təsir (yalnız oxu): 23 Buraxılış nəticəsi, 22-si dəyişər, −2 … +4 bal. Riyaziyyat balları azalır
(əmsal 4 → 3.125), tədris dili artır (2 → 2.5). Yenidən hesablama edilməyib — qərar gözləyir.

## Blok qruplarının çəkiləri — I(Rİ) və III(TC)

Bu iki altqrupun tavanı 350 idi, çünki çəkilərdən biri yanlış yazılmışdı (cəm 3.5). DİM qaydası hər qrupda
iki fənn ×1.5, biri ×1.0 → 400. I(Rİ)-də fizika, III(TC)-də tarix 1 → 1.5 edildi. Digər qruplara toxunulmadı.
Canlı bazada bu qruplarda nəticə yoxdur, data dəyişmədi.
