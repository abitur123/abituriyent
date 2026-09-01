# Ödəniş sistemi — Yığım (yigim.az)

## Vəziyyət

Ödəniş **nüvəsi hazırdır** və provayderdən asılı deyil. Yığım ilə müqavilə
bağlanandan sonra doldurulmalı olan **tək fayl**: `server/payments/yigim.js`.

```
PAYMENT_PROVIDER=none     → pullu axınlar bağlıdır (production defoltu)
PAYMENT_PROVIDER=manual   → dərhal təsdiq, YALNIZ inkişaf üçün
                            (production-da server start etmir)
PAYMENT_PROVIDER=yigim    → Yığım (konfiqurasiya tələb edir)
```

## Vəziyyət maşını

```
created ──▶ pending ──▶ paid      ← abunəlik/paket YALNIZ burada açılır
               │
               ├──────▶ failed
               └──────▶ expired   (30 dəqiqə)
            paid ─────▶ refunded
```

**Əsas qayda:** client-in «ödədim» deməsi heç nə ifadə etmir. Məhsul yalnız
Yığım-ın imzalanmış callback-i gələndən sonra verilir.

Nüvə (`server/payments/index.js`) bunları özü edir — adapterdə təkrarlamaq lazım deyil:

- sifariş nömrəsinin yaradılması (təxmin edilə bilməyən `ABTR-…`)
- **qiymətin serverdə hesablanması** (client-dən heç vaxt qəbul edilmir)
- **məbləğ uyğunluğunun yoxlanması** (provayder fərqli məbləğ təsdiqləsə rədd)
- **idempotency** (təkrar callback dublikat abunəlik/komissiya yaratmır)
- vaxtı keçmiş sifarişlərin bağlanması
- audit jurnalına yazılması
- müəllim komissiyasının hesablanması

## Yığım-dan lazım olan məlumatlar

Bunları inteqrasiya sənədindən götürüb `server/payments/yigim.js` faylındakı
`❗TODO` nöqtələrinə yazın:

| # | Nə lazımdır | Harada istifadə olunur |
|---|---|---|
| 1 | **API base URL** (test və prod ayrı-ayrı) | `YIGIM_API_BASE` |
| 2 | **Merchant ID / terminal ID** | `YIGIM_MERCHANT_ID` |
| 3 | **Gizli açar (secret key)** | `YIGIM_SECRET_KEY` |
| 4 | **Ödəniş yaratma endpoint-i** — dəqiq yol və metod | `createPayment()` |
| 5 | **Sorğu sahələrinin adları** (order id, amount, currency, description, return/cancel/callback url) | `createPayment()` payload |
| 6 | **Məbləğ formatı** — manat (25.00) yoxsa qəpik (2500)? | `amountMinor` |
| 7 | **Cavab sahələri** — ödəniş səhifəsinin URL-i və tranzaksiya id-si hansı açarlarda gəlir | `createPayment()` cavabı |
| 8 | **İmza alqoritmi** — HMAC-SHA256? SHA256? hansı sahələr, hansı ardıcıllıq, hex yoxsa base64? | `sign()` |
| 9 | **Callback (webhook) formatı** — JSON yoxsa form-urlencoded, sahə adları | `parseCallback()` |
| 10 | **Status dəyərləri** — `success`/`approved`/`1`/`COMPLETED`? | `parseCallback()` |
| 11 | **Callback imza sahəsinin adı** (`signature`/`sign`/`hash`) | `verifyCallback()` |
| 12 | **Yığım-ın IP diapazonu** (varsa) | `YIGIM_ALLOWED_IPS` |
| 13 | **Geri qaytarma (refund) endpoint-i** | sonra əlavə olunacaq |
| 14 | **Test kartları** və test mühiti | sınaq üçün |

> ⚠ 6, 8 və 10-cu bəndlərdə bir simvol səhv olsa ödənişlər səssizcə uğursuz
> olur və ya imza yoxlanışından keçmir. Sənəddəki nümunə ilə hərfi tutuşdurun.

## Yığım panelində qeyd olunacaq ünvanlar

```
Callback / Webhook :  https://abituriyent.az/api/pay/callback/yigim
Uğurlu qayıdış     :  https://abituriyent.az/Student.dc.html?pay=ok
İmtina             :  https://abituriyent.az/Student.dc.html?pay=cancel
```

## .env

```bash
PAYMENT_PROVIDER=yigim
YIGIM_MERCHANT_ID=...
YIGIM_SECRET_KEY=...
YIGIM_API_BASE=https://...
YIGIM_CALLBACK_URL=https://abituriyent.az/api/pay/callback/yigim
YIGIM_RETURN_URL=https://abituriyent.az/Student.dc.html?pay=ok
YIGIM_CANCEL_URL=https://abituriyent.az/Student.dc.html?pay=cancel
YIGIM_ALLOWED_IPS=            # sənəddə IP siyahısı varsa
```

Açarlar verilməsə server **start etmir** — səhv konfiqurasiya ilə canlıya
çıxmağın qarşısı alınır.

## API

| Endpoint | Təsvir |
|---|---|
| `POST /api/pay/start` | ödəniş başladır → `{ payUrl, orderId, amount }` |
| `GET /api/pay/status?orderId=` | sifarişin vəziyyəti (yalnız sahibi/admin) |
| `GET /api/pay/config` | aktiv provayder |
| `GET /api/pay/orders` | sifariş siyahısı (admin hamısını görür) |
| `POST /api/pay/callback/yigim` | Yığım callback-i — **imza yoxlanılır** |

Frontend dəyişmir: mövcud «Abunə ol» / «Paketi al» düymələri `AbtrSub.subscribe()`
və `AbtrSub.pay()` çağırır; `abtr-sync.js` provayder aktivdirsə istifadəçini
ödəniş səhifəsinə yönləndirir.

## Sınaq ardıcıllığı (müqavilədən sonra)

1. `PAYMENT_PROVIDER=yigim` + test açarları ilə işə salın
2. Abunə ol → Yığım səhifəsinə yönləndirmə olurmu?
3. Test kartı ilə ödəniş → callback gəlirmi?
4. `GET /api/pay/status` → `paid` olurmu?
5. Abunəlik açılırmı, müəllim komissiyası yaranırmı?
6. **Eyni callback-i əl ilə iki dəfə göndərin** → ikinci dəfə heç nə dəyişməməlidir
7. **Səhv imza ilə callback göndərin** → `403 bad_signature` gəlməlidir
8. **Fərqli məbləğlə callback** → `amount_mismatch`, abunəlik AÇILMAMALIDIR
9. İmtina / uğursuz ödəniş → abunəlik açılmamalıdır
10. Yalnız bunlar keçəndən sonra prod açarlarına keçin

## Hazırkı test əhatəsi

`npm test` — ödəniş bölməsində 12 yoxlama: qiymət bütövlüyü, idempotency,
naməlum sifariş, aktiv olmayan provayder, başqasının sifarişinə giriş,
konfiqurasiyasız Yığım adapterinin sorğuları rədd etməsi.
