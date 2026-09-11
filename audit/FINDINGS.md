# Audit — tapıntılar

| # | Sahə | Ciddilik | Problem | Fayl:sətir | Status |
|---|------|----------|---------|-----------|--------|
| 1 | Server / hesablar | YÜKSƏK | `putAccount()` hər çağırışda müstəqil async upsert başladır (`track(sb.upsertAccount(acc))`), sıra zəmanəti yoxdur. Eyni hesabı ard-arda iki dəfə yeniləyəndə köhnə yazı sonuncu düşə və yeni vəziyyəti UDA bilər. | server/store.js:237-243 | AÇIQ |
| 2 | İmtahan / nəticə | YÜKSƏK | Qeydin `date` sahəsi client-dən gəlir və birbaşa Postgres `timestamptz`-ə yazılırdı. Yararsız tarix (pozuq qeyd, səhv saat) bütün INSERT-i rədd edir → **imtahan nəticəsi İTİR**, istifadəçi isə 500 görür. | server/results.js:61, server/server.js:638 | DÜZƏLDİLDİ |
| 3 | Təhlükəsizlik / auth | **KRİTİK** | `/api/auth/register` rolu client-dən qəbul edirdi: `{"role":"admin"}` göndərən istənilən şəxs ADMIN hesabı yaradırdı. `verify.js` isə adminə e-poçt təsdiqini tamamilə keçirdi → təsdiqsiz tam platforma nəzarəti. Canlı bazada təkrarlandı. | server/auth.js:122, server/verify.js:81 | DÜZƏLDİLDİ |
| 4 | İmtahan / bal | **KRİTİK** | `verifyRecord()` client-in `tc` sayğaclarını hədsiz qəbul edirdi: `tc:{math:{c:9999,k:9999,w:9999}}` → **dim = 257550** (dimMax 400). Tələbə öz balını istənilən rəqəmə qaldıra, liderlik və reytinqi saxtalaşdıra bilirdi. Canlı bazada təkrarlandı. | server/scoring.js:131-160 | DÜZƏLDİLDİ |
| 5 | Server / yazı | **KRİTİK** | `route()` API budağında promise qaytarmırdı, ona görə `handler`-dəki `await route(...)` heç nə gözləmirdi və `done()` (flushWrites/ledger/subs/pushChanges) sorğu HƏLƏ icradaykən işləyirdi. `settle()` çağırmayan endpointlərin, ən əsası `POST /api/state`-in yazıları Vercel-də itirdi. | server/server.js:1336 | DÜZƏLDİLDİ |
