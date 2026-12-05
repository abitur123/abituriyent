# Mövzu İdarəetməsi — Audit + İcra Hesabatı

**Tarix:** 2026-12-04 · **Fokus:** Müəllim Paneli (spec-ə uyğun) · **Kommit:** `e3d8cd9` (LOKAL, push olunmayıb)

---

## 1. Mövzu mənbələrinin dəqiq tərifi (source values)

| Mənbə | Açar | Struktur | Sahib / icazə |
|-------|------|----------|----------------|
| **Qlobal** (`source:'global'`) | `abtr_topics` | `{ [subjId]: [{id:'tp-…', name, order, active}] }` | **Admin sahibidir** (keys.js `ADMIN_WRITE`). Hamı oxuyur, yalnız admin yazır. Müəllim üçün **yalnız-oxuma**. |
| **Şəxsi** (`source:'private'`) | `abtr_teacher.tTopics` | `{ [subjId]: [{id:'tpv-…', name, active, order, owner, createdAt}] }` | **Müəllim sahibidir.** `abtr_teacher` server-də e-poçt üzrə map olunur → hər müəllimdə **təcrid**. `owner` sahəsi mənşəyi ştamplayır. |

Birləşmə qaydası: `_topicsForSubject(sid)` = qlobal + şəxsi, **ad üzrə dedupe** (qlobal üstün tutulur).

---

## 2. Audit — mövcud vəziyyət

### ✅ İşləyən
- **Admin paneli mövzu CRUD** (`Admin.dc.html:9006+`): əlavə (ad üzrə dedupe), adını dəyiş (sual etiketlərinə kaskad), aktiv/deaktiv, sil (suallar qorunur), sırala. `abtr_topics`-ə yazır + backend refresh.
- **keys.js** `abtr_topics`-i `ADMIN_WRITE`-də saxlayır → müəllim yaza bilmir (təhlükəsizlik toxunulmadı).
- **Admin sual yaradılışında** mövzu `datalist` (abtr_topics[subj]) var.

### ⚠️ Yarımçıq / Yox idi (icradan ƏVVƏL)
- Müəllim paneli `abtr_topics`-i **ümumiyyətlə işlətmirdi**.
- Müəllim sual yaradılışında mövzu **sərbəst-mətn** input idi (`Teacher.dc.html` 2 yer), qlobal/şəxsi anlayışı yox, **məcburi deyildi**.
- Müəllimdə **şəxsi mövzu** anlayışı yox idi.
- Avto-paket generatoru (`genAdmPkg`) sualları **çətinlik/tipə** görə seçir — **mövzuya görə YOX**. (Paket-səviyyə çatışmazlıq işarəsi var: az sual olanda paket `shell/draft` olur, amma mövzu-fərqli deyil.)

---

## 3. Bu kommitdə İCRA olundu (Müəllim Paneli — əsas fokus)

1. **Data qatı** — `tTopics` state (xəritə) + `qTopicNew`; `_saveTeacher` yazır, hidrasiya oxuyur (owner-ştamplı, təcrid).
2. **Helperlər** — `_globalTopics` (yalnız-oxuma, aktiv), `_privateTopics` (owner daşıyır), `_topicsForSubject` (birləşmə + dedupe).
3. **Sual yaradılışı** — sərbəst-mətn sahə **çip seçicisi** ilə əvəz olundu: qlobal + şəxsi çiplər (şəxsi `·şəxsi` + bənövşəyi), seçiləni vurğulayır. **İnline şəxsi-mövzu yaratma** (owner-ştamp, qlobal/şəxsiyə qarşı dedupe, dərhal seçilir). Hər iki şablon yolu (manual + AI) + hər iki VM bloku (normal + adminView).
4. **Mövzu MƏCBURİDİR** — `saveQ` boş mövzuda toast + dayanır.
5. **Test** — `server/topicmgmt.test.js` (31 yoxlama), tam suite yaşıl. Student paneli **toxunulmadı**.

---

## 4. Qalan iş (növbəti increment — təsdiq gözləyir)

- **A. «Mövzular» idarəetmə bölməsi** (müəllim sidebar): şəxsi mövzular — adını dəyiş / arxiv / sil; qlobal — yalnız-oxuma siyahı; axtarış + fənn süzgəci.
- **B. Avto-paket mövzu seçimi**: `genAdmPkg`-ə çox-seçimli mövzu filtri + hər mövzu üçün **mövcud sual sayı** validasiyası + **çatışmazlıq popup** + indikator.
- **C. Admin paneli təkmilləşdirmələri**: mövzu başına sual sayı göstəricisi, müəllim şəxsi mövzularına admin baxışı (lazımdırsa).

> Spec qeydi: push və Vercel deploy **icazə ilə**. Hazırda hamısı lokal kommitdir.
