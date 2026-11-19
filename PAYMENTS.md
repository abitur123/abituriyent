# Ödəniş sistemi — Yığım (MAGNET Merchant API v2.0)

## Vəziyyət

Ödəniş **nüvəsi + Yığım adapteri HAZIRDIR** (sənəd: *YIGIM MAGNET Merchant API
v2.0*, one-step `type=SMS` axını). Kod yazılıb və test olunub, amma **aktiv
deyil** — yalnız Yığım hesab məlumatları `.env`-ə qoyulub `PAYMENT_PROVIDER=yigim`
ediləndə işə düşür.

```
PAYMENT_PROVIDER=none     → pullu axınlar bağlıdır (production defoltu, HAZIRKI)
PAYMENT_PROVIDER=manual   → dərhal təsdiq, YALNIZ inkişaf üçün (prod-da start etmir)
PAYMENT_PROVIDER=yigim    → Yığım (açarlar verilməsə server start ETMİR)
```

## Vəziyyət maşını (provayderdən asılı deyil)

```
created ──▶ pending ──▶ paid      ← abunəlik/paket YALNIZ burada açılır
               │
               ├──────▶ failed
               └──────▶ expired   (30 dəqiqə)
            paid ─────▶ refunded
```

**Əsas qayda:** client-in «ödədim» deməsi heç nə ifadə etmir. Məhsul yalnız
Yığım-ın `/payment/status` cavabı `code=0, status="00"` olanda verilir.

Nüvə (`server/payments/index.js`) bunları özü edir — adapterdə təkrarlanmır:
sifariş nömrəsi (`ABTR-…`), **qiymətin serverdə hesablanması**, məbləğ uyğunluğu,
**idempotency** (təkrar callback dublikat vermir), vaxt aşımı, audit, komissiya.

## Yığım modeli (sənəddən)

- Bütün sorğular **GET**, iki başlıq: `X-Merchant`, `X-API-Key`, üstəgəl `X-Type: JSON`.
- Məbləğ **minor units** (1050 = 10.50 AZN). Valyuta numerik: **944 = AZN**.
- **İMZA YOXDUR.** Təhlükəsizlik: callback yalnız `?reference=…` gətirir; həqiqi
  nəticə **server→server `/payment/status`** ilə alınır (sənəd: *single source of truth*).
  Saxta callback pulsuz abunəlik aça bilməz.
- Endpoint-lər: `/payment/create`, `/payment/status` (+ gələcək: `charge`, `cancel`, `refund`).
- Status: `00`=ödənildi, `S0/S2`=prosesdə, `S4`=ləğv, `01..09`=bank imtinası.

Hamısı `server/payments/yigim.js`-də tətbiq olunub. Yoxlama: `server/payment-yigim.test.js`
(`npm test` zəncirində, 22 yoxlama, real şəbəkəsiz — fetch mock).

## Aktivləşdirmək üçün Yığım-dan lazım olan (yeganə qalan addım)

| Dəyişən | Nədir |
|---|---|
| `YIGIM_MERCHANT_ID` | `X-Merchant` dəyəri (məs. `AZC0001`) |
| `YIGIM_API_KEY` | `X-API-Key` (serverdə saxla, heç vaxt client-də) |
| `YIGIM_BILLER` | terminal (biller) ID — `BLR…` |
| `YIGIM_TEMPLATE` | ödəniş səhifəsi şablonu — `TPL…` |
| `YIGIM_API_BASE` | `https://sandbox.api.pay.yigim.az` (test) / `https://api.pay.yigim.az` (prod) |

> Hər merchant əvvəlcə **sandbox** məlumatları alır; production açarları test
> keçəndən sonra verilir. Əvvəlcə sandbox-da sınaq kartları ilə yoxlanmalıdır.

## Yığım panelində qeyd olunacaq ünvanlar

```
Callback / Webhook :  https://eva.az/api/pay/callback/yigim
Uğurlu qayıdış     :  https://eva.az/Student.dc.html?pay=ok
İmtina             :  https://eva.az/Student.dc.html?pay=cancel
```

## .env (aktivləşdirmə)

```bash
PAYMENT_PROVIDER=yigim
YIGIM_MERCHANT_ID=AZC0001
YIGIM_API_KEY=...
YIGIM_BILLER=BLR0001
YIGIM_TEMPLATE=TPL0001
YIGIM_API_BASE=https://sandbox.api.pay.yigim.az   # prod: https://api.pay.yigim.az
YIGIM_LANGUAGE=az
YIGIM_CALLBACK_URL=https://eva.az/api/pay/callback/yigim
YIGIM_RETURN_URL=https://eva.az/Student.dc.html?pay=ok
YIGIM_CANCEL_URL=https://eva.az/Student.dc.html?pay=cancel
YIGIM_ALLOWED_IPS=            # sənəddə IP siyahısı varsa, vergüllə
```

Açarlar natamam olsa server **start etmir** — səhv konfiqurasiya ilə canlıya
çıxmağın qarşısı alınır.

## Hələ əlavə olunmayan (lazım olanda)

- Saxlanılan kartla ödəniş (`/payment/execute`), iki-mərhələli DMS hold
  (`/payment/charge`, `/payment/cancel`) və geri qaytarma (`/payment/refund`).
  Abunəlik/paket satışı üçün one-step (SMS) kifayətdir; bunlar sonra asanlıqla
  əlavə olunur (eyni auth + GET modeli).
