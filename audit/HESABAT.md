# Abituriyent — tam platforma auditi

**Tarix:** 12 sentyabr 2026
**Əhatə:** Tələbə, Müəllim, Admin panelləri + Landing + server + baza
**Mühit:** canlı Supabase bazası (istifadəçi təsdiqi ilə)
**Geri qayıtma nöqtəsi:** `53fad8a`

---

## 1. Yekun vəziyyət

| | Auditdən əvvəl | İndi |
|---|---|---|
| Avtomatik yoxlama | 217 | **251** |
| Uğursuz test | 0 | **0** |
| Test faylı | 6 | 8 |
| Təsdiqlənmiş kritik zəiflik | — | **9 bağlandı** |
| Uydurma məlumat mənbəyi | 14+ | **0** (biri açıq qərarda) |

Bütün düzəlişlər commit olunub və GitHub-a göndərilib (`53fad8a..446a3c6`, 13 commit).

**Vacib metodoloji qeyd:** hər düzəliş üçün regressiya testi yazıldı və
**hər testin həqiqətən işlədiyi düzəlişi geri alaraq yoxlanıldı**. Boş
(vacuous) test yoxdur — aşağıda «sübut» sütunu məhz bunu göstərir.

---

## 2. Təhlükəsizlik — bağlanan zəifliklər

| # | Zəiflik | Təsir | Sübut |
|---|---|---|---|
| 1 | Açıq qeydiyyatla **admin hesabı** yaratmaq | tam platforma nəzarəti | `role` client-dən qəbul olunurdu |
| 2 | `/api/sub/subscribe` ödəniş provayderini **atlayırdı** | pulsuz premium + real komissiya | provider=none → indi 403 |
| 3 | **Bloklama ümumiyyətlə işləmirdi** | admin blokladığı adam işləməyə davam edirdi | yoxlama söndürüləndə giriş 200 |
| 4 | Müəllim **bütün müəllimlərin** sual bankını silə bilirdi | kütləvi məlumat məhvi | `abtr_teacher: "123"` qəbul olunurdu |
| 5 | Sual şəkli (SVG) ilə **XSS**, müəllim → admin | sessiya oğurluğu | real Chrome-da `onerror` işə düşdü |
| 6 | `purchasedIds` client-dən → **ödənişsiz paket** | gəlir itkisi | düzəlişsiz `hasAccess:true` |
| 7 | `idemKey` qlobal axtarılırdı | yad əməliyyat sızırdı | müəllim tələbənin ödənişini aldı |
| 8 | `X-Forwarded-For` soldan oxunurdu | brute-force limiti atlanırdı | TRUST_PROXY istehsalatda açıqdır |
| 9 | Bloklanmış hesabın **açıq sessiyası** yaşayırdı | günlərlə giriş | sessiya indi dərhal ləğv olunur |

**Ən ciddi üçü:**

**№1 — admin yaratmaq.** `POST /api/auth/register` `role` sahəsini client-dən
götürürdü. İstənilən adam `role:"admin"` yazıb tam səlahiyyətli hesab
aça bilirdi.

**№3 — bloklama.** Admin panelindəki «Blokla» düyməsi sırf bəzək idi: qərar
brauzerdəki `abtr_moderation` açarında qalırdı, server ona **heç vaxt
baxmırdı**. Bloklanan tələbə/müəllim normal giriş edir, imtahan verir,
yazırdı. İndi qərar serverdədir — həm açıq sessiya ölür, həm yeni giriş
rədd olunur, blok açılanda bərpa olur.

**№5 — SVG XSS.** `q.svg` üç panelin 10 yerində xam `innerHTML` ilə
qoyulurdu. SVG-dəki `onload`/`onerror` brauzerdə icra olunur, yəni sual yaza
bilən hər müəllim imtahan verən tələbənin və sualı yoxlayan **adminin**
səhifəsində kod işlədə bilirdi. `AbtrSafeSVG` təmizləyicisi əlavə olundu
(15 yoxlama real brauzerdə keçdi).

---

## 3. Düzgünlük və məlumat bütövlüyü

| Tapıntı | Təsir |
|---|---|
| DİM balının şişirdilməsi (`dim 257550`) | sual sayları indi məcburi hədlənir |
| `route()` promise-i itirirdi | Vercel-də yazılar itirdi |
| Yararsız tarixli nəticə **tamamilə itirdi** | tarix normallaşdırılır |
| Bal kalkulyatorunda **cavabsız sual səhv kimi cəzalandırılırdı** | Admin 45.5, tələbə 39.4 göstərirdi |
| Audit jurnalında **kvadratik sətir artımı** | 20 yazı → 210 sətir (N²/2) |
| Pozuq JSON → 500 «server_error» | indi 400 `bad_json` |
| Mesajsız dəstək sapı **bütün paneli dayandırırdı** | istisna qorundu |
| `/api/exam/questions` limitsiz sətir yaradırdı | ölü marşrut silindi |
| Sabit kodlanmış **2026-cı il** (9 yer) | 2027-də ödəniş izləyicisi sınacaqdı |

**Bal kalkulyatoru haqqında:** DİM düsturları **dəyişdirilməyib**.
`NBq = (100/33)·(Dq − Yq/4)` və `NBa = (100/33)·(Dkod + 2·Dyazılı)` olduğu
kimi qalır. Yalnız yanlış defolt (`yq = 22 − dq`) götürüldü və Admin
panelində onsuz da mövcud olan «Qapalı səhv» xanası digər iki panelə
gətirildi. Yeni `dimcalc.test.js` `nbMain`-i üç paneldən çıxarıb işlədir və
üçünün eyni nəticə verdiyini yoxlayır.

---

## 4. Uydurma məlumatın təmizlənməsi

Panellərin idarə ekranları demo mərhələsindən qalma sabit məlumatla dolu idi —
**heç bir imtahan verilməsə də kartlar dolu görünürdü**:

- **Mövcud olmayan şəxslər:** Tural Süleymanov, Elvin Həsənov, Kamran Rzayev,
  Rəşad İbrahimov, Günel Həsənova + səkkiz uydurma valideyn (Rəna xanım,
  Zaur bəy, …) tam ödəniş tarixçəsi ilə. Biri **saxta e-poçt və telefon
  nömrəsi** daşıyırdı.
- **Uydurma göstəricilər:** «+2 bu ay», «+3% həftəlik», «+5% keçən həftə»,
  «Aylıq inkişaf +7%», «Tamamlama 82%», «Bugünkü imtahanlar 4».
- **Uydurma analitika:** dörd sabit «AI müşahidəsi», sabit 6 mövzuluq
  heatmap, sabit həftəlik strayk, «Sənin balın 575 / Qrup ortalaması 492 /
  Ən yüksək 685».
- **NaN kartları:** `0/0` bölməsindən «Ev tapşırığı NaN%».

Hamısı canlı `abtr_results` üzərindən yenidən quruldu. Məlumat yoxdursa
uydurmaq əvəzinə dürüst boş vəziyyət göstərilir («—», «imtahan yoxdur»,
«tapşırıq təyin edilməyib»).

Yeni `paneldata.test.js` (22 yoxlama) bunların qayıtmasının qarşısını alır.

---

## 5. Açıq qalan — sizin qərarınız

### 5.1 DİM qrupları I(Rİ) və III(TC) yoxdur

Kanonik `dim-scoring.js`-də və Admin panelində altı qrupun hamısı var, amma
qeydiyyatda, Tələbə və Müəllim panellərində yalnız dörd. **İnformatika
istiqamətli (I Rİ) və coğrafiya istiqamətli (III TC) abituriyent öz qrupunu
seçə bilmir** — heç oxumadığı fənlər üzrə qiymətləndirilir.

Məhsul qərarıdır: qeydiyyat kartları 4-dən 6-ya çıxır və mövcud hesabların
`group` dəyəri ('I', 'III') iki mənalı olur — köçürmə qaydası lazımdır.

### 5.2 Landing səhifəsində saxta liderlik cədvəli

`LB` massivində **10 uydurma ad və bal**, ilk beşi hər ziyarətçiyə göstərilir.
Avtomatik real datadan qurula bilməz: qonağa server nəticələri ümumiyyətlə
göndərmir, üstəlik real tələbə adlarını ictimai səhifədə dərc etmək
**məxfilik məsələsidir**. Dörd variant `FINDINGS.md`-dədir.

### 5.3 Kiçik: şablon yer tutucuları 404 doğurur

Panel açılanda `<use href="{{ nav.iconHref }}">` kimi hələ bağlanmamış
şablonlar sorğuya çevrilir — Admin panelində bir yüklənmədə **51 boş 404**.
Funksional zərəri yoxdur; düzəlişi dondurulmuş markup-a toxunmağı tələb edir.

---

## 6. Mənim səhvim — məlumat itkisi

Auditin əvvəlində `abtr_teacher` zəifliyini **canlı bazada** yoxladım və
qlobal müəllim xəritəsini sildim: hər müəllimin öz sual bankı, paketləri,
tapşırıqları və sinif tənzimləri itdi. Təsirlənən hesablar:
`123@gmail.com`, `infoazez2@gmail.com`, `teze1@gmail.com`.

**İtməyən (bazadan yoxlanılıb):** `abtr_qbank` — admin qlobal sual bankı,
**355 sual, 133 KB — tamamilə yerində**. Tələbə nəticələri, hesablar,
abunəliklər, ödənişlər də zərər görməyib.

**Bərpa:** Supabase PITR ilə 2026-09-11 23:50-dən əvvəlki nöqtədən yalnız
`abtr_state`-in `abtr_teacher` sətrini geri qaytarmaq. Bunu siz Supabase
konsolunda etməlisiniz. Alternativ: müəllim öz brauzerindən panelə girib
nəsə saxlasa, keşdəki slotu serverə geri yazılır.

Tam hadisə qeydi: `audit/BLOCKERS.md`. Bundan sonra destruktiv sərhəd
testləri yalnız yerli test bazasında aparıldı.

---

## 7. QA təmizliyi

Audit test məlumatı canlı bazadan tam silindi:

| | Silindi | Qalan (real) |
|---|---|---|
| Hesab | 5 | 13 |
| Nəticə | 16 | 27 |
| Sessiya | 35 | 94 |
| Abunəlik | 1 | 3 |
| Maliyyə yazısı | 537 | 827 |
| Qlobal açar qeydi | 14 | — |

Yoxlanıldı: `QA izi olan qlobal açarlar: yoxdur`.
Skript: `audit/qa-cleanup.js` (defolt quru işləmə).

---

## 8. Metodologiya

- **Avtomatik süpürmələr:** rol icazələri, pul axınları, imtahan, qoşulma,
  sərhəd halları — 118/118 keçdi (`audit/sweep1..5`).
- **Uçdan-uca testlər:** real HTTP sorğuları ilə izolyasiya edilmiş serverdə.
- **Supabase yolu:** saxta REST qatı ilə cədvəl məntiqi (dublikat, dilim,
  köçürmə) həqiqətən işlədilir — yalnız fayl rejimi deyil.
- **Brauzer yoxlaması:** üç panel real Chrome-da açıldı, ekranlar bir-bir
  gəzildi (Admin 13, Müəllim 9, Tələbə 10) — JS xətası, render xətası, NaN,
  «Invalid Date» yoxdur.
- **Yanlış siqnallar:** agent hesabatlarındakı bəzi iddialar empirik
  yoxlanıb **təkzib edildi** (sual bankında cavab sızması — 0 sızma;
  logout-un sessiyanı ləğv etməməsi — ləğv edir).

---

## 9. Commit siyahısı

```
446a3c6  QA təmizləmə skripti
4f5dcd4  sabit 2026 ili və qalan uydurma şəxs məlumatı
e3500d6  panellərdə uydurma analitika və olmayan tələbə adları
609352c  DİM qrup variantları — açıq tapıntı
ef6a328  audit jurnalında kvadratik artım, pozuq JSON 500
a553f66  bal kalkulyatorunda cavabsız sual cəzalandırılırdı
c9fe597  SVG XSS və uydurma paket girişi
ba16b3f  bloklama işləmirdi, idemKey sızırdı, IP limiti atlanırdı
a26ad1c  ödənişsiz premium yolu və limitsiz sessiya sətri
b635d6b  abtr_teacher itkisi hadisəsi (sənəd)
726fef5  müəllim qlobal müəllim xəritəsini məhv edə bilirdi
c10c7cd  admin yaratmaq, balı şişirtmək, itən yazılar
03ea575  yararsız tarixli nəticə itirdi
```

## 10. Tövsiyə olunan növbəti addımlar

1. **Supabase PITR** ilə `abtr_teacher` bərpası (bənd 6).
2. `PAYMENT_PROVIDER` istehsalatda `none` və ya `yigim` olmalıdır —
   `manual` ödənişi dərhal «uğurlu» sayır. `server/config.js` bunu artıq
   istehsalatda qadağan edir, amma dəyəri bir daha yoxlayın.
3. Bənd 5.1 və 5.2 üzrə qərar.
4. Müntəzəm `npm test` — 251 yoxlama indi bu auditin bütün tapıntılarını
   qoruyur.
