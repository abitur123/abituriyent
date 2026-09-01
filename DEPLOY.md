# Domenə yerləşdirmə

## 1. Server hazırlığı

Node.js ≥ 18 lazımdır. Asılılıq yoxdur — `npm install` tələb olunmur.

```bash
git clone <repo> /var/www/abituriyent
cd /var/www/abituriyent
cp .env.example .env
```

`.env` faylında **mütləq** dəyişin:

```
NODE_ENV=production
SEED_DEMO=0
HTTPS=1
TRUST_PROXY=1
ABTR_ADMIN_EMAIL=sizin@domen.az
ABTR_ADMIN_PASSWORD=<ən azı 12 simvol, güclü parol>
ANTHROPIC_API_KEY=sk-ant-...        # AI funksiyaları üçün
```

> Server production-da təhlükəsiz olmayan konfiqurasiya ilə **başlamayacaq** —
> demo hesablar açıqdırsa, admin parolu yoxdursa və ya HTTPS söndürülübsə
> xəta verib dayanır.

İlk işə salma:

```bash
node server/server.js
```

Admin parolunu `.env`-də verməmisinizsə, konsolda **bir dəfə** göstərilən
təsadüfi parolu saxlayın.

## 2. Reverse proxy (nginx) + HTTPS

```nginx
server {
    listen 443 ssl http2;
    server_name abituriyent.az www.abituriyent.az;

    ssl_certificate     /etc/letsencrypt/live/abituriyent.az/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/abituriyent.az/privkey.pem;

    client_max_body_size 15m;          # fayl yükləmələri üçün

    location / {
        proxy_pass http://127.0.0.1:5173;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # SSE (canlı sinxronizasiya) üçün vacibdir
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 24h;
    }
}

server {
    listen 80;
    server_name abituriyent.az www.abituriyent.az;
    return 301 https://$host$request_uri;
}
```

Sertifikat: `certbot --nginx -d abituriyent.az -d www.abituriyent.az`

## 3. Servis kimi işə salma (systemd)

`/etc/systemd/system/abituriyent.service`:

```ini
[Unit]
Description=Abituriyent
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/var/www/abituriyent
EnvironmentFile=/var/www/abituriyent/.env
ExecStart=/usr/bin/node server/server.js
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
```

```bash
systemctl enable --now abituriyent
journalctl -u abituriyent -f
```

> **Vacib:** yalnız BİR proses işləyə bilər. Baza lock faylı ilə qorunur —
> ikinci proses başlamağa çalışsa aydın xəta ilə dayanacaq. `pm2 cluster`
> və ya bir neçə replika İSTİFADƏ ETMƏYİN.

## 4. Yedəkləmə

Server hər 30 dəqiqədən bir avtomatik yedək götürür:
`server/data/backups/` (son 10 ədəd saxlanılır).

Baza korlanarsa server avtomatik ən son sağlam yedəkdən bərpa edir.

Xarici yedək (tövsiyə olunur):

```bash
0 3 * * * tar czf /backup/abtr-$(date +\%F).tgz /var/www/abituriyent/server/data
```

Yedəklənməli qovluq: `server/data/` (baza + yüklənmiş fayllar).

## 5. Yoxlama siyahısı

```bash
npm test                                  # 63 uçdan-uca yoxlama
curl -s https://abituriyent.az/api/health # {"ok":true,...,"env":"production"}
```

- [ ] `env: "production"` qaytarır
- [ ] Demo hesablarla giriş **alınmır** (`abituriyent@abituriyent.az`)
- [ ] Admin hesabı ilə giriş alınır
- [ ] Cookie-də `Secure` və `__Host-` prefiksi var (DevTools → Application)
- [ ] Səhv parolu 9 dəfə yazanda `429` gəlir
- [ ] Tələbə hesabı ilə `/api/admin/users` → `403`
- [ ] `https://domen/server/data/db.json` → `403/404`
- [ ] Səhifədə xarici sorğu yoxdur (DevTools → Network, yalnız öz domeniniz)
- [ ] AI funksiyası cavab verir (açar veriblərsə)

---

## Nə hazırdır, nə yox

### Hazırdır
Auth (scrypt + Secure sessiya) · rol yoxlaması · brute-force qorunması ·
təhlükəsizlik başlıqları · server tərəfi bal hesablanması · imtahan cavablarının
gizlədilməsi · AI proxy · fayl saxlanması · yedəkləmə və bərpa · sıfır CDN
asılılığı · canlı sinxronizasiya (SSE).

### Hələ yox — **real pul qəbul etməzdən əvvəl mütləq**
**Ödəniş provayderi yoxdur.** `subscribe()` serverdə düzgün qeyd yaradır və
qiyməti plandan götürür, amma heç bir banka/provayderə müraciət etmir —
ödəniş dərhal «uğurlu» sayılır. Real pul üçün provayder inteqrasiyası +
webhook (imza yoxlaması, idempotency) tələb olunur.

Yəni sayt indi **pulsuz istifadə üçün** canlı ola bilər; ödənişli abunəliyi
provayder qoşulana qədər söndürün.

### Miqyas qeydləri
Baza tək JSON faylıdır (atomik yazı + lock + yedək). Bir neçə min istifadəçiyə
qədər problemsizdir. Daha böyük yüklənmədə PostgreSQL-ə keçid lazımdır —
`server/store.js` tək toxunulacaq fayldır.

Mobil cihazlar: panellər masaüstü üçündür, telefonda «Kompüterdən giriş tələb
olunur» bildirişi çıxır. Landing səhifəsi mobildə normal işləyir.
