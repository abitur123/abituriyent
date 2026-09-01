# Backend (Sentyabr 2026 — quruldu)

Node.js backend `server/` altında, **sıfır asılılıq**, `npm start` (port 5173).
Baza: `server/data/db.json` — atomik JSON store. Dəyərlər **string** olaraq
saxlanılır: frontend-in `AbtrDB.getItem()` nə gözləyirsə, tam olaraq o.
Beləliklə heç bir shape uyğunsuzluğu və adapter/mapper ehtiyacı yaranmır.

## İnteqrasiya nöqtəsi

**`abtr-backend.js`** — `AbtrDB` write-through cache adapteri:

- boot-da sinxron `GET /api/state` → yaddaş Map-ı (panellər sinxron oxuyur)
- yazılar debounce (400 ms) ilə `POST /api/state`
- canlı sinxronizasiya SSE: `/api/events` → `abtr:sync` hadisəsi
- **server yoxdursa avtomatik `localStorage` rejiminə düşür** — UI dəyişmir

**`abtr-sync.js`** — abunəlik / ödəniş / payout / imtahan əməliyyatlarını serverə
yönləndirir. Model: optimistik lokal yazı (UI dərhal cavab alır, bugünkü kimi)
+ server avtoritet reconcile. Funksiya imzaları və sinxron qaytarma **eyni qalır**.

## Açar sahələri

| Sahə | Açarlar |
|---|---|
| Per-user | `abtr_user_student`, `abtr_examPaused/Done`, `abtr_taskDone`, `abtr_hwDone/Seen`, `abt-reg`, `abtr_dashW_*`, `abtr_tdashW_*` |
| Yalnız admin yazır | `abtr_admin`, `abtr_subPlans`, `abtr_commTiers/Settings`, `abtr_moderation`, `abtr_users` |
| Yalnız server yazır | `abtr_payTx`, `abtr_commTx`, `abtr_payouts`, `abtr_subs`, `abtr_subAudit`, `abtr_results` |
| Qalanı | qlobal, rola görə yazıla bilər |

## Həll olunan audit maddələri

| ID | Nə edildi |
|---|---|
| AUDIT-001 | Real auth: `scrypt` hash, httpOnly sessiya cookie. Rol **serverdə** yoxlanılır; `?role=` yalnız naviqasiyadır. |
| AUDIT-002 | Bütün data serverdə; client yazıları rol və açar üzrə filtrlənir. |
| AUDIT-003 | Qiymət **yalnız** serverdəki plandan. `idemKey` ilə dublikat ödəniş bloklanır. |
| AUDIT-004 | Bal serverdə yenidən hesablanır (`verifyRecord`); uyğunsuzluq audit jurnalına düşür. Cavabsız sual axını (`/api/exam/questions`) da hazırdır. |
| AUDIT-008 | `hasFeature` / `examAccess` serverdə. |
| AUDIT-005/006/007 | `data-layer.js`-də artıq həll olunmuşdu (reserved statusu, `reverseByPayment`, `priceAtStart`); server eyni məntiqi mirror edir və test edir. |

## UI dəyişiklikləri (yalnız texniki zərurət)

Dizayn, markup, stil, animasiya və axınlara **toxunulmayıb**. Dəyişənlər:

1. Helmet-ə 2 script sətri (`abtr-backend.js`, `abtr-sync.js`) — 4 fayl.
2. `get USER()` email-i `abt-reg`-dən götürür (əvvəl rolun sabit demo emaili idi —
   çoxistifadəçili rejimdə bütün nəticələr demo hesaba yazılardı).
3. `data-layer.js`: `if (!window.AbtrDB)` mühafizəsi + backend rejimində lokal
   seed reset-inin atlanması.
4. Admin: istifadə olunmayan `ADM_PAYMENTS` silindi; `ADM_EXAMS` üzərindəki
   uydurma «12 480 dəfə verilib» rəqəmləri **canlı** `abtr_results`-dan hesablanır.
5. Landing: demo şifrə ipucu real seed parolu ilə uyğunlaşdırıldı.
6. `dim-scoring.js` ESM → universal script (**formullar toxunulmayıb**); artıq
   server və brauzer üçün tək mənbədir.

## Test

`npm test` — 39 uçdan-uca yoxlama: auth, authorization, state izolyasiyası,
qiymət bütövlüyü, idempotency, komissiya riyaziyyatı, refund reversal,
payout axını, imtahan balının serverdə düzəldilməsi və **panel/server DİM paritetı**.

## Növbəti addımlar

- Real ödəniş provayderi + webhook (hazırda ödəniş dərhal «uğurlu» sayılır).
- Tam cavabsız imtahan axını: exam runner-i `/api/exam/questions` üzərinə keçirmək
  (endpoint və `window.AbtrExam` hazırdır, runner hələ lokal bankdan oxuyur).
- Fayl storage (hazırda şəkil/audio base64 data-URL, 4.5 MB limit).
- Böyük siyahılar üçün server-side pagination.
