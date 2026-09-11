# Audit — tapıntılar

| # | Sahə | Ciddilik | Problem | Fayl:sətir | Status |
|---|------|----------|---------|-----------|--------|
| 1 | Server / hesablar | YÜKSƏK | `putAccount()` hər çağırışda müstəqil async upsert başladır (`track(sb.upsertAccount(acc))`), sıra zəmanəti yoxdur. Eyni hesabı ard-arda iki dəfə yeniləyəndə köhnə yazı sonuncu düşə və yeni vəziyyəti UDA bilər. | server/store.js:237-243 | AÇIQ |
| 2 | İmtahan / nəticə | YÜKSƏK | Qeydin `date` sahəsi client-dən gəlir və birbaşa Postgres `timestamptz`-ə yazılırdı. Yararsız tarix (pozuq qeyd, səhv saat) bütün INSERT-i rədd edir → **imtahan nəticəsi İTİR**, istifadəçi isə 500 görür. | server/results.js:61, server/server.js:638 | DÜZƏLDİLDİ |
