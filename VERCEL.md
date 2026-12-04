# Vercel + Supabase — canlıya çıxma (addım-addım)

Nəticə: `https://abituriyent-xxxx.vercel.app` ünvanında işləyən sayt —
qeydiyyat, giriş, imtahan, nəticə, admin paneli. Data Supabase-də qalıcıdır.

Vaxt: ~20 dəqiqə. Hər ikisinin pulsuz planı bəs edir.

---

## 1 · Supabase — baza

1. [supabase.com](https://supabase.com) → **New project**
   - Name: `abituriyent`
   - Database password: güclü parol seçin (sonra lazım olmayacaq, amma saxlayın)
   - Region: **Frankfurt** (Azərbaycana ən yaxını)
2. Layihə hazır olanda sol menyudan **SQL Editor** → **New query**
3. Bu repodakı [`supabase/schema.sql`](supabase/schema.sql) faylının **bütün
   məzmununu** kopyalayıb yapışdırın → **Run**
4. Yaşıl `Success` görünməlidir. Bu, `abtr` schema-sında 3 cədvəl + storage bucket yaradır.

### Data API (VACİB)

5. **Data API → Overview** → «Enable Data API» **açın** → Save
6. **Data API → Settings → Exposed schemas** →
   - `abtr` **əlavə edin**
   - `public` **çıxarın** ⚠
   - Save

> Niyə `public` çıxarılmalıdır: `public` açıq olsa, orada RLS-siz cədvəl varsa
> hamısı ictimai olur. Bizim cədvəllər `abtr`-dədir və RLS ilə qorunur.
> Backend hər sorğuda `Accept-Profile: abtr` göndərir, ona görə sıralama önəmli deyil.

### Açarları götürün

**Settings → API** bölməsində:

| Supabase-də adı | Bizdə |
|---|---|
| Project URL | `SUPABASE_URL` |
| `service_role` **secret** | `SUPABASE_SERVICE_ROLE_KEY` |

> ⚠ **`anon` açarı DEYİL.** `service_role` lazımdır — o, RLS-i bypass edir.
> Bu açar yalnız serverdə qalır, brauzerə heç vaxt getmir.

---

## 2 · Lokalda yoxlayın (deploy-dan əvvəl)

`.env` faylı yaradın:

```bash
SUPABASE_URL=https://xxxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJhbGci...
```

Sonra:

```bash
node --env-file=.env server/check-supabase.js
```

Hamısı ✓ olmalıdır. Əgər `açar service_role-dur` yoxlaması ✗ verirsə,
səhvən `anon` açarını götürmüsünüz.

---

## 3 · GitHub

```bash
git init
git add .
git commit -m "Abituriyent — backend + frontend"
git branch -M main
git remote add origin https://github.com/<istifadeci>/abituriyent.git
git push -u origin main
```

> `.gitignore` artıq `server/data/`, `.env` və `.vercel` qovluqlarını kənarlaşdırır —
> baza və açarlar GitHub-a getmir.

---

## 4 · Vercel

1. [vercel.com](https://vercel.com) → **Add New → Project**
2. GitHub reposunu seçin → **Import**
3. **Framework Preset: Other** (dəyişməyin, `vercel.json` özü işini görür)
4. **Environment Variables** bölməsinə aşağıdakıları əlavə edin:

```
SUPABASE_URL                = https://xxxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY   = eyJhbGci...
NODE_ENV                    = production
HTTPS                       = 1
TRUST_PROXY                 = 1
SEED_DEMO                   = 0
ABTR_ADMIN_EMAIL            = sizin@email.az
ABTR_ADMIN_PASSWORD         = <ən azı 12 simvol, güclü>
PAYMENT_PROVIDER            = none
```

**Email təsdiqi üçün** ([resend.com](https://resend.com) → API Keys):



> Domen təsdiqlənməyibsə Resend yalnız **öz hesabınızın e-poçtuna** göndərir.
> Ona görə Resend-ə sınaqda istifadə edəcəyiniz e-poçtla qeydiyyatdan keçin.

İstəyə bağlı (AI funksiyaları üçün):

```
ANTHROPIC_API_KEY           = sk-ant-...
```

5. **Deploy** → 1-2 dəqiqə gözləyin.

---

## 5 · Yoxlayın

Vercel sizə `https://abituriyent-xxxx.vercel.app` verəcək.

```
https://<sizin-ünvan>/api/health
```

Bunu qaytarmalıdır:

```json
{"ok":true,"env":"production","storage":"supabase", ...}
```

`"storage":"supabase"` görmürsünüzsə env dəyişənləri düzgün qoyulmayıb.

Sonra:

| Səhifə | Ünvan |
|---|---|
| Landing | `https://<ünvan>/` |
| Tələbə | `https://<ünvan>/Student.dc.html` |
| Müəllim | `https://<ünvan>/Teacher.dc.html` |
| Admin | `https://<ünvan>/Admin.dc.html` |

**Sınaq ardıcıllığı:**

1. Landing → **Qeydiyyat** → yeni email + şifrə ilə qeydiyyatdan keçin
2. Panel açılmalıdır, adınız sol aşağıda görünməlidir
3. Brauzeri **tam bağlayın**, yenidən açın → **hesabınız yerində olmalıdır**
   (əvvəl bu, Vercel-də itirdi — indi Supabase-dədir)
4. Supabase → **Table Editor** → `abtr_accounts` → sətrinizi görün
5. Admin hesabı ilə `Admin.dc.html`-ə girin → istifadəçi siyahısında özünüzü görün

---

## 6 · Öz domeniniz (sonra)

Vercel → Project → **Settings → Domains** → domeni əlavə edin.
Vercel DNS qeydlərini göstərəcək, domen provayderinizdə qeyd edin.
HTTPS avtomatik qoşulur.

Domen qoşulandan sonra Yığım callback URL-ini yeniləməyi unutmayın
([`PAYMENTS.md`](PAYMENTS.md)).

---

## Bu quruluşda nələr fərqlidir

| | Vercel + Supabase | Öz serveriniz (VPS) |
|---|---|---|
| Data | Supabase Postgres ✓ | JSON fayl |
| Şəkillər | Supabase Storage ✓ | Disk |
| Canlı sinxronizasiya | 15 saniyəlik yeniləmə | SSE (anlıq) |
| İlk sorğu | ~1-2 san (cold start) | anlıq |
| Yedəkləmə | Supabase avtomatik | öz skriptiniz |
| Qiymət | pulsuz plan bəs edir | ~5 \$/ay |
| Miqyas | avtomatik | əl ilə |

**SSE əvəzinə dövri yeniləmə:** serverless funksiyalarda uzunömürlü bağlantı
saxlamaq olmur. `abtr-backend.js` bunu özü aşkarlayır və 15 saniyədən bir
sakit yeniləməyə keçir (səhifə fonda olanda sorğu göndərmir). Panellər arası
dəyişikliklər anlıq yox, ~15 saniyə gecikmə ilə görünür.

**Cold start:** funksiya uzun müddət çağırılmayıbsa ilk sorğu 1-2 saniyə çəkir.
Sonrakılar sürətlidir.

---

## Problemlər

**`db_unavailable` xətası** → env dəyişənləri səhvdir və ya `schema.sql` işə
salınmayıb. `npm run check` ilə yoxlayın.

**Qeydiyyat işləyir, amma yenidən girəndə hesab yoxdur** → `SUPABASE_*`
dəyişənləri Vercel-də qoyulmayıb, sayt fayl rejiminə düşüb. `/api/health`-də
`"storage":"file"` görsəniz səbəb budur.

**`açar service_role-dur` yoxlaması ✗** → `anon` açarını götürmüsünüz.
RLS aktivdir, `anon` heç nə oxuya bilməz. (Yeni format `sb_secret_...` da işləyir.)

**`PGRST002 — Could not query the database for the schema cache`** → Data API
söndürülüb. Yuxarıdakı «Data API» bölməsinə baxın.

**`PGRST106 — Invalid schema: abtr`** → Exposed schemas siyahısında `abtr` yoxdur.

**`PGRST205 — Could not find the table public.abtr_...`** → `public` hələ də açıqdır
və defolt schema kimi işləyir; `public`-i siyahıdan çıxarın.

**Açarda yararsız simvol xətası** → açarı əl ilə seçib kopyalamısınız və etiket/boşluq
düşüb. Supabase-dəki kopyalama düyməsindən istifadə edin.

**Şəkil yüklənmir** → Supabase → Storage → `abtr-uploads` bucket-i **public**
olmalıdır.

**Env dəyişənini dəyişdim, təsir etmir** → Vercel-də env dəyişikliyi yeni
deploy tələb edir: Deployments → ⋯ → **Redeploy**.

---

## 7 · Deploy Hook — komanda ilə redeploy

Git auto-deploy dayandısa, redeploy-u bir komanda ilə başlatmaq üçün Deploy Hook qurun.

1. Vercel → Project → **Settings → Git → Deploy Hooks**
2. **Create Hook**:
   - Hook Name: `redeploy`
   - Git Branch: `main`
3. **Create** → yaranan URL-i kopyalayın:
   `https://api.vercel.com/v1/integrations/deploy/prj_.../...`

   > ⚠ Bu URL-in özü gizli tokendir — onu bilən hər kəs deploy başlada bilər.
   > Repoya yazmayın; yalnız `.env`-ə (o, `.gitignore`-dadır).

4. Repodakı `.env` faylına əlavə edin:

   ```bash
   VERCEL_DEPLOY_HOOK=https://api.vercel.com/v1/integrations/deploy/prj_.../...
   ```

5. Redeploy:

   ```bash
   npm run redeploy
   ```

   Son `main` commit-indən yeni deploy başlayır. Gedişat: Deployments bölməsində.

> Hook URL-i olmadan `npm run redeploy` nə edəcəyini addım-addım göstərir və
> heç nə başlatmır. URL `.env`-dədir deyə parol/açar tələb olunmur.
