# Audit — bloklayıcı və atlanmış hallar

İşi dayandıra biləcək hər problem burada izahla qeyd olunur, audit isə davam edir.

| # | Vaxt | Sahə | Nə baş verdi | Niyə atlandı | Sonrakı addım |
|---|------|------|--------------|--------------|----------------|
| 1 | süpürgə 1 | Hesab yaratma | QA müəllim və admin hesablarında `emailVerified=true` yazısı itdi (yuxarıdakı yarış). | Audit dayanmadı — bayraq yenidən qoyuldu. | Tapıntı #1 kimi qeyd olundu, düzəliş mərhələsində həll ediləcək. |

## HADİSƏ — 2026-09-12 — `abtr_teacher` canlı bazada silindi (mənim səhvim)

**Nə oldu.** Agent tapıntısını yoxlayarkən `POST /api/state` üçün obyekt
olmayan dəyər testini **canlı bazada** icra etdim:
`abtr_teacher: "[]" / "null" / "mətn" / "123"`. Hər biri qəbul olundu və
qlobal müəllim xəritəsi skalyar `123` ilə əvəz olundu.

**İtən.** `abtr_teacher` açarındakı BÜTÜN müəllim slotları — hər müəllimin
öz sual bankı (`tQBank`), öz paketləri, tapşırıqları, sinif tənzimləri.
Real müəllim hesabları: `123@gmail.com`, `infoazez2@gmail.com`,
`teze1@gmail.com`.

**İtMƏYƏN (yoxlanıldı).** `abtr_qbank` (admin qlobal sual bankı, 355 sual,
133 KB) toxunulmayıb. `abtr_results`, `abtr_accounts`, `abtr_subs`,
`abtr_ledger`, `abtr_admin`, `abtr_users`, `abtr_joinReqs` — hamısı yerində.
Tələbə nəticələri, hesablar və abunəliklər **zərər görməyib**.

**İndiki vəziyyət.** Açar `{}` olaraq bərpa edildi (parse xətası yoxdur,
panel açılır). Müəllim panelinə girən müəllim öz slotunu yenidən yaradır.

**Bərpa yolları.**
1. Supabase PITR (Point-in-Time Recovery) — plan dəstəkləyirsə,
   2026-09-11 23:50-dən əvvəlki nöqtəyə yalnız `abtr_state` cədvəlinin
   `key='abtr_teacher'` sətrini çıxarmaq. Ən tam bərpa.
2. Müəllimin öz brauzerindəki `localStorage` (write-through keş) — həmin
   müəllim panelinə girib nəsə saxlayanda öz slotu serverə geri yazılır.
3. Bərpa olmasa müəllim sual bankını yenidən qurmalıdır.

**Səbəb (mənim tərəfimdə).** Destruktiv sərhəd testini canlı bazada,
əvvəlcədən ehtiyat nüsxə götürmədən icra etdim. Bundan sonra belə testlər
yalnız yerli/saxta baza üzərində (`server/test.js`) aparılır.

**Düzəliş.** `726fef5` — obyekt olmayan `abtr_teacher` dəyəri artıq
`bad_shape` ilə rədd olunur; 5 yararsız forma üçün reqressiya testi var.
