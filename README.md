# Abituriyent

Onlayn universitet qəbul sınaq-imtahan platforması (çoxdilli: AZ / EN / RU).
Tələbə, müəllim və admin panelləri — imtahan, nəticə analitikası, abunəlik,
ödəniş izləmə və müəllim komissiya sistemi.

> **Status:** frontend + backend işlək. Frontend dizaynı **dondurulub** —
> backend ona uyğunlaşdırılıb, əksi yox.

---

## İşə salmaq

```bash
npm start
```

Sonra brauzerdə:

| Panel | Ünvan |
|---|---|
| Landing | http://127.0.0.1:5173/Landing%20Page.dc.html |
| Tələbə | http://127.0.0.1:5173/Student.dc.html |
| Müəllim | http://127.0.0.1:5173/Teacher.dc.html |
| Admin | http://127.0.0.1:5173/Admin.dc.html |

Asılılıq yoxdur (`npm install` lazım deyil) — yalnız Node.js ≥ 18.

### Demo hesablar

| Rol | E-poçt | Parol |
|---|---|---|
| Admin | `admin@abituriyent.az` | `Abituriyent2026` |
| Müəllim | `muellim@abituriyent.az` | `Abituriyent2026` |
| Tələbə | `abituriyent@abituriyent.az` | `Abituriyent2026` |

Parolu dəyişmək: `ABTR_DEMO_PASSWORD=...`. Production-da söndürmək: `SEED_DEMO=0`.

### Digər əmrlər

```bash
npm test     # uçdan-uca test (75 yoxlama)
npm run reset # bazanı sıfırla və yenidən seed et
```

---

## Arxitektura

```
Brauzer (.dc.html panelləri — dizayn DONDURULUB)
        │  window.AbtrDB.getItem/setItem   (sinxron, dəyişməyib)
        ▼
abtr-backend.js      write-through cache adapteri
        │  boot: GET /api/state → yaddaş Map-ı
        │  yazı: debounce → POST /api/state
        │  SSE:  /api/events → canlı sinxronizasiya
        ▼
abtr-sync.js         biznes əməliyyatlarını serverə yönləndirir
        ▼
server/              Node.js backend (sıfır asılılıq)
        ▼
server/data/db.json  atomik JSON store
```

**Əsas prinsip:** panellər heç vaxt birbaşa `localStorage`-a toxunmur — hər şey
`window.AbtrDB`-dən keçir. Ona görə backend inteqrasiyası UI-da **sıfır**
dəyişiklik tələb etdi.

**Server yoxdursa** (fayl birbaşa açılıb və ya backend işləmir) adapter
avtomatik `localStorage` rejiminə düşür və tətbiq əvvəlki kimi işləyir.

### Fayllar

| Fayl | Rol |
|---|---|
| `Landing Page.dc.html` | açılış səhifəsi, giriş/qeydiyyat |
| `Student.dc.html` | tələbə paneli |
| `Teacher.dc.html` | müəllim paneli |
| `Admin.dc.html` | admin paneli |
| `abtr-backend.js` | AbtrDB → API adapteri (**inteqrasiya nöqtəsi**) |
| `abtr-sync.js` | abunəlik/ödəniş/imtahan əməliyyatlarının server körpüsü |
| `data-layer.js` | repozitoriya qatı (AbtrSub, AbtrEarn, AbtrMod, AbtrAudit) |
| `dim-scoring.js` | DİM bal formulları — **server və brauzer üçün tək mənbə** |
| `server/` | backend (auth, state, billing, scoring, SSE) |

---

## API

| Endpoint | Təsvir |
|---|---|
| `GET /api/state` | istifadəçinin tam state snapshot-u (qlobal + şəxsi) |
| `POST /api/state` | batch yazı (rol yoxlaması ilə) |
| `GET /api/events` | SSE — canlı sinxronizasiya |
| `POST /api/auth/register\|login\|logout` | autentifikasiya |
| `GET /api/auth/me` | cari istifadəçi |
| `POST /api/sub/subscribe\|cancel\|resume\|refund\|buy` | abunəlik və ödəniş |
| `GET /api/earn/summary`, `POST /api/earn/payout` | müəllim gəliri |
| `POST /api/exam/questions\|submit` | imtahan (server tərəfi qiymətləndirmə) |
| `GET /api/admin/users\|stats` | admin (403 ilə qorunur) |

---

## Domenə yerləşdirmə

**Vercel + Supabase:** [VERCEL.md](VERCEL.md) — addım-addım.
Ödəniş: [PAYMENTS.md](PAYMENTS.md) (Yığım/yigim.az).
Tam təlimat: [DEPLOY.md](DEPLOY.md) — nginx + HTTPS, systemd, yedəkləmə,
yoxlama siyahısı. Konfiqurasiya: [.env.example](.env.example).

> Production-da server təhlükəsiz olmayan konfiqurasiya ilə **başlamır**:
> demo hesablar açıqdırsa, admin parolu yoxdursa və ya HTTPS söndürülübsə
> xəta verib dayanır.

## Təhlükəsizlik

- Parollar `scrypt` ilə hash-lanır; sessiya httpOnly + Secure (`__Host-`) cookie-dədir.
- Login brute-force qorunması (IP və email üzrə ayrı limit + kilidləmə).
- Təhlükəsizlik başlıqları: nosniff, X-Frame-Options, Referrer-Policy, HSTS.
- Sıfır xarici asılılıq: React/Babel/Poppins yerli xidmət olunur.
- AI açarı yalnız serverdə; brauzer `/api/ai/complete` proxy-sindən keçir.
- Şəkillər diskdə saxlanılır (magic-byte yoxlaması, HTML/SVG rədd edilir).
- Baza: tək yazıçı lock-u, atomik yazı + fsync, avtomatik yedək və bərpa.
- Rol **serverdə** yoxlanılır — `?role=` parametri yalnız naviqasiyadır.
- Qiymət heç vaxt client-dən qəbul edilmir; plandan götürülür.
- Ödəniş, komissiya, payout, audit və nəticə açarlarına client yaza bilmir.
- İmtahan balı serverdə yenidən hesablanır; uyğunsuzluq audit jurnalına düşür.
- Sual bankı tələbəyə **cavabsız** gedir; açar yalnız təhvildən sonra verilir.
- `idemKey` ilə dublikat ödəniş bloklanır.

## DİM bal sistemi

Formullar `dim-scoring.js`-dədir və **dəyişdirilməməlidir**. Server və panel eyni
faylı istifadə edir — `npm test` panel/server paritetini yoxlayır.
