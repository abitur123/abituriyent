# BACKEND INTEQRASİYA TAPŞIRIĞI — Abituriyent Platforması

> **Bu sənəd Claude Code üçündür.** Məqsəd: mövcud işlək frontend-i **heç bir dizayn, axın və ya UI dəyişikliyi etmədən** real backend-ə bağlamaq.

---

## 0. ƏN VACİB QAYDA

**UI-a toxunma.** Bu arxivdəki `.dc.html` fayllarındakı markup, stillər, mətnlər, rənglər, animasiyalar, ekran axınları, hesablama formulaları — hamısı son vəziyyətdədir və dəyişdirilməməlidir.

Dəyişməli olan **yalnız bir fayldır**: `data-layer.js` — daha dəqiq, onun içindəki storage adapteri.

Səbəb: platformadakı bütün məlumat əməliyyatları qəsdən tək bir adapterdən keçir. Panellər birbaşa `localStorage`-a müraciət etmir; `window.AbtrDB` interfeysindən istifadə edir. Adapteri əvəzləsən, bütün platforma avtomatik backend-ə keçir.

**Etmə:**
- `.dc.html` fayllarını yenidən yazma, komponentlərə bölmə, React/Next/Vue-ya köçürmə
- Hesablama formullarını dəyişmə (xüsusilə DİM balı — aşağıda §6)
- Ekran adlarını, route-ları, localStorage açar adlarını dəyişmə
- «Daha yaxşı olar» deyə struktur refaktoru

**Et:**
- `data-layer.js`-dəki `AbtrDB` adapterini server API-yə bağla
- Backend API-ni aşağıdakı data modelinə uyğun qur
- Auth, authorization, server-side scoring və ödəniş inteqrasiyasını əlavə et

---

## 1. LAYİHƏNİN QURULUŞU

```
Landing Page.dc.html   — açılış səhifəsi, qeydiyyat/giriş (AZ/RU)
Student.dc.html        — tələbə paneli (imtahan, nəticələr, liderlik, abunəlik, profil)
Teacher.dc.html        — müəllim paneli (tələbələr, sual bankı, paketlər, ödəniş nəzarəti, gəlir)
Admin.dc.html          — admin paneli (istifadəçilər, paketlər, maliyyə, moderasiya, audit)
data-layer.js          — ⭐ TƏK İNTEQRASİYA NÖQTƏSİ (AbtrDB + repozitoriyalar)
dim-scoring.js         — DİM bal hesablanması (RƏSMİ — dəyişmə)
support.js             — runtime (avtomatik yaradılır, toxunma)
CLAUDE.md              — dizayn tokenləri və layihə qeydləri
AUDIT.md               — mövcud audit hesabatı (problemlərin siyahısı)
```

Texnologiya: build-siz, brauzerdə işləyən HTML komponentləri. Bundler yoxdur, npm yoxdur, framework yoxdur. Fayllar birbaşa brauzerdə açılır.

---

## 2. İNTEQRASİYA NÖQTƏSİ — `data-layer.js`

Faylın başında bu adapter var:

```js
var AbtrDB = {
  getItem: function(k){ return localStorage.getItem(k); },
  setItem: function(k,v){ localStorage.setItem(k,v); },
  removeItem: function(k){ localStorage.removeItem(k); }
};
window.AbtrDB = AbtrDB;
```

Üzərində repozitoriya qatları var: `window.AbtrData`, `window.AbtrSub`, `window.AbtrEarn`, `window.AbtrAudit`, `window.AbtrQR`.

### İnteqrasiya strategiyası (tövsiyə olunan)

**Mərhələ 1 — sinxron kеш + arxa fon sinxronizasiyası.** Panellər `AbtrDB.getItem()`-i **sinxron** çağırır. Ona görə ən az riskli yol:

1. Səhifə yüklənəndə serverdən bütün istifadəçiyə aid state-i bir sorğu ilə çək (`GET /api/state`) və yaddaşdakı `Map`-a yaz
2. `getItem` həmin `Map`-dan sinxron oxusun
3. `setItem` həm `Map`-ı yeniləsin, həm də debounce ilə serverə `PATCH /api/state/:key` göndərsin
4. WebSocket/SSE ilə serverdən dəyişiklik gələndə `Map` yenilənsin + `window.dispatchEvent(new Event('abtr:sync'))`

Bu yanaşma UI-da **sıfır dəyişiklik** tələb edir.

**Mərhələ 2 — kritik əməliyyatları serverə köçür** (§5, §6, §7).

---

## 3. STORAGE AÇARLARI VƏ DATA MODELİ

Hər açar bir JSON dəyəri saxlayır. Backend-də bunlar cədvəllərə çevrilməlidir.

| Açar | Məzmun | Təklif olunan cədvəl |
|---|---|---|
| `abtr_users` | bütün istifadəçilər (`{id,email,role,firstName,lastName,phone,status,group}`) | `users` |
| `abt-reg` | qeydiyyat yazıları | `users` (birləşdir) |
| `abtr_teacher` | cari müəllimin profili (`{subject, code}`) | `teacher_profiles` |
| `abtr_teacherStudents` | müəllim–tələbə əlaqələri | `teacher_students` |
| `abtr_results` | imtahan nəticələri (`{user,name,role,group,stage,subjects{},dim,date}`) | `exam_attempts` + `attempt_answers` |
| `abtr_admin` | admin state (`{admPkgs, adminQList, adminMats, adminTeam, adminBlog, adminNews, admPlans, admExpenses, admIncomes}`) | ayrı cədvəllərə böl: `packages`, `questions`, `materials`, `admin_team`, `posts`, `plans`, `expenses`, `incomes` |
| `abtr_subPlans` | abunə planları (`{code,name,price,period,role,active,features[]}`) | `subscription_plans` |
| `abtr_subs` | aktiv abunəliklər (`{email,planCode,start,end,cancelAtEnd}`) | `subscriptions` |
| `abtr_payTx` | ödəniş tarixçəsi (`{id,email,amount,status,date,kind}`) | `payments` |
| `abtr_commTx` | komissiya ledgeri (`{id,teacher,paymentId,amount,pct,status}`) | `commissions` |
| `abtr_payouts` | payout sorğuları | `payouts` |
| `abtr_qreports` | sual reportları | `question_reports` |
| `abtr_audit` | audit jurnalı | `audit_log` |
| `abtr_supportThreads` | dəstək çatı | `support_threads` + `support_messages` |
| `abtr_dashW_<email>` | tələbə dashboard fərdiləşdirməsi | `user_preferences` |
| `abtr_tdashW_<email>` | müəllim dashboard fərdiləşdirməsi | `user_preferences` |
| `abtr_seed_v` | demo seed versiyası | — (production-da lazım deyil) |

⚠️ **Açar adlarını dəyişmə** — panellər onlara ada görə müraciət edir.

---

## 4. REPOZİTORİYA API-LƏRİ (mövcud müqavilə)

Bu funksiyalar panellər tərəfindən çağırılır. **İmzalarını saxla**, içini backend-ə yönləndir.

### `window.AbtrSub` — abunəlik
```
plans(role)                → plan siyahısı
get(email)                 → aktiv abunəlik və ya null
subscribe(email, planCode) → abunəlik yarat + ödəniş yaz
cancel(email)              → dövr sonunda ləğv
payments(email?)           → ödəniş tarixçəsi
hasFeature(email, feature) → entitlement yoxlaması
examAccess(email, pkg, owned) → {allowed, source: 'free'|'purchased'|'subscription'|'locked'}
stats()                    → {active, mrr, arr, rows[]}
```

### `window.AbtrEarn` — müəllim gəliri
```
currentRate(teacherEmail)  → {pct, tier}
balance(teacherEmail)      → {pending, available, paid, lifetime}
activePayingStudents(t)    → unikal ödəniş edən tələbə sayı
backfill()                 → keçmiş ödənişlərdən komissiya yarat
requestPayout(t, amount)   → payout sorğusu
setPayout(id, status)      → admin təsdiq/rədd
reverse(commissionId)      → komissiya geri dönüşü
```

Komissiya pillələri: `1–9 → 10%`, `10–24 → 12%`, `25–49 → 15%`, `50–99 → 20%`, `100+ → 25%`.

### `window.AbtrAudit` — audit jurnalı
```
log({actor, action, resource, resourceId, before, after})
list(filter?)
```

### `window.AbtrQR` — sual reportları
```
add({questionId, reporter, reason, note, scope})
list(filter?)
resolve(id, resolution)
```

### `window.AbtrData` — ümumi repozitoriyalar
async metodlar: `users`, `results`, `packages`, `materials` üzərində CRUD.

---

## 5. AUDİTDƏ TAPILAN PRODUCTION BLOCKER-LƏR

Bunlar frontend-də **qəsdən həll edilməyib** — backend olmadan həll oluna bilməz. `AUDIT.md`-də tam təsvir var.

| ID | Problem | Backend-də nə etməli |
|---|---|---|
| AUDIT-001 | Auth yoxdur, rol URL parametridir (`?role=admin`) | Server session/JWT + rol middleware. **UI-dakı rol keçidini saxla** — o, yalnız demo naviqasiyasıdır; server rolu token-dən oxusun |
| AUDIT-002 | Bütün data client-də | Bütün yazıları server validasiyasından keçir |
| AUDIT-003 | Ödəniş saxtadır — dərhal «uğurlu» | Real provayder + webhook + signature verification + idempotency. **Qiymət yalnız backend-dən** |
| AUDIT-004 | Bal client-də hesablanır, düzgün cavablar client-ə göndərilir | Sualları cavabsız göndər; submit-i serverdə qiymətləndir (`dim-scoring.js` məntiqini serverə köçür — formulları dəyişmədən) |
| AUDIT-005 | Payout rədd ediləndə komissiya `paid` qalır | `reserved` statusu əlavə et: sorğu → reserved, təsdiq → paid, rədd → available |
| AUDIT-006 | Refund komissiya reversal-ı işə salmır | Refund axınını `paymentId` üzrə `reverse()`-ə bağla |
| AUDIT-007 | Abunəlikdə qiymət snapshot-u yoxdur | `subscriptions.price_at_start` sahəsi; MRR onu istifadə etsin |
| AUDIT-008 | Entitlement client-də | `hasFeature` və `examAccess` serverdə; AI çağırışları server proxy ilə |

---

## 6. DİM BAL SİSTEMİ — DƏYİŞMƏ

`dim-scoring.js` rəsmi formulları saxlayır. Serverə köçürəndə **hərfi köçür**:

**I Mərhələ «Buraxılış» (maks 300):**
- Azərbaycan dili: `(100/40)×(2w+c)`, c≤20, w≤10
- Riyaziyyat: `(100/32)×(2w+k+c)`, c≤13, k≤5, w≤7
- İngilis dili: `(100/37)×(2w+c)`, c≤23, w≤7

**II Mərhələ «Blok» (maks 400):** hər fən 22 qapalı + 5 kod + 3 yazılı
- `NBq = (100/33)(Dq − Yq/4)`, min 0 (Yq = yalnız səhvlər)
- `NBa = (100/33)(Dkod + 2·Dyazılı)`
- Çəkilər: I(RK) math1.5/phys1.5/chem1 · I(Rİ) math1.5/inf1/phys1.5 · II math1.5/geo1.5/hist1 · III(DT) az1.5/hist1.5/lit1 · III(TC) az1.5/geo1/hist1.5 · IV bio1.5/chem1.5/phys1

Ümumi maksimum 700. Yuvarlaqlaşdırma: 0.1.

---

## 7. FAYL YÜKLƏMƏLƏRİ

Hazırda şəkillər və audio (dinləmə sualları) base64 data-URL kimi saxlanılır, 4.5 MB limitlə. Backend-də:

- Obyekt storage (S3/R2) + imzalanmış URL-lər
- `questions.image_url`, `questions.audio_url` sahələri
- **Frontend dəyişikliyi lazım deyil**: `q.image` və `q.audio` sahələrinə data-URL əvəzinə adi URL yazsan, `<img src>` və `<audio src>` eyni işləyir
- Limiti backend qoyduqdan sonra `data-layer.js`-dəki client limitini qaldıra bilərsən

---

## 8. REAL-TIME

Panellər arasında canlı sinxronizasiya lazımdır (dəstək çatı, admin bildirişləri, paket dərci). Hazırda 3–4 saniyəlik polling var. Backend-də WebSocket/SSE ilə əvəzlə — `AbtrDB` keşini yenilə və `forceUpdate` tetiklə; UI-da dəyişiklik lazım deyil.

---

## 9. DEMO İSTİFADƏÇİLƏR (seed)

```
Müəllim: Məcid Bağırov · Kimya · muellim@abituriyent.az · kod MCB-2481
Tələbə:  Xəzər Bağırlı · abituriyent@abituriyent.az (Məcid müəllimin tələbəsi)
```

Production seed-də bunları saxlama; `abtr_seed_v` mexanizmini söndür.

---

## 10. TƏHVİL SIRASI

1. **Faza 1** — Backend + DB sxemi + `GET /api/state` + `PATCH /api/state/:key`; `AbtrDB` adapterini bağla. UI dəyişmir, data serverdə saxlanır.
2. **Faza 2** — Auth + rol authorization; rol URL parametrini token-dən gələn rolla əvəzlə (UI-dakı naviqasiya qalır).
3. **Faza 3** — Server-side scoring (AUDIT-004) və entitlement (AUDIT-008).
4. **Faza 4** — Ödəniş provayderi + webhook + refund/payout axınları (AUDIT-003, 005, 006, 007).
5. **Faza 5** — Fayl storage, real-time, performans (pagination, index).

Hər fazadan sonra: dəyişdirilmiş faylların siyahısı, migration-lar, yeni endpoint-lər və **UI-ın pozulmadığının təsdiqi**.

---

## 11. QƏBUL MEYARLARI

- [ ] `.dc.html` fayllarında **sıfır** vizual/axın dəyişikliyi
- [ ] Bütün data serverdə saxlanılır; başqa cihazdan giriş eyni məlumatı göstərir
- [ ] Rol yoxlaması serverdə; tələbə admin endpoint-inə 403 alır
- [ ] Bal serverdə hesablanır; düzgün cavablar imtahan zamanı client-ə göndərilmir
- [ ] Qiymət client-dən qəbul edilmir
- [ ] Duplicate webhook duplicate komissiya yaratmır
- [ ] Payout rədd ediləndə balans geri qayıdır
- [ ] Refund komissiya reversal-ı işə salır
- [ ] DİM balları köhnə nəticələrlə eyni çıxır (reqressiya testi)
