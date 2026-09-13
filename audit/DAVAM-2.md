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
