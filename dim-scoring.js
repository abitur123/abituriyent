// DIM (Dövlət İmtahan Mərkəzi) rəsmi bal hesablama qaydaları — DƏYİŞMƏ!
// I MƏRHƏLƏ — BURAXILIŞ (maks 300): Tədris dili, Riyaziyyat, Xarici dil (hər fən nisbi bal).
//   Tədris dili (20 qapalı + 10 yazılı):                  NB = (100/40) × (2×Dyazılı + Dqapalı)
//   Riyaziyyat  (13 qapalı + 5 kod açıq + 7 yazılı):      NB = (100/32) × (2×Dyazılı + Dkod + Dqapalı)
//   Xarici dil  (23 qapalı + 7 yazılı):                   NB = (100/37) × (2×Dyazılı + Dqapalı)
//   Qapalı/kod açıq: düz = 1 bal, səhv çıxılmır. Yazılı: 0, 1/3, 1/2, 2/3, 1.
// II MƏRHƏLƏ — BLOK / QƏBUL (maks 400): hər fən 30 sual (22 qapalı + 5 kod açıq + 3 yazılı).
//   NBq = (100/33) × (Dq − Yq/4); mənfidirsə 0.  (Yq = SƏHV qapalı sayı; cavabsız çıxılmır)
//   NBa = (100/33) × (Dkod + 2×Dyazılı).  NB = NBq + NBa. Sonra çəki əmsalı.
// Çəki əmsalları: I(RK): Riy×1.5 Fiz×1.5 Kim×1 | I(Rİ): Riy×1.5 İnf×1 Fiz×1.5 | II: Riy×1.5 Coğ×1.5 Tar×1
//   III(DT): AzD×1.5 Tar×1.5 Ədb×1 | III(TC): AzD×1.5 Coğ×1 Tar×1.5 | IV: Bio×1.5 Kim×1.5 Fiz×1
// ÜMUMİ = I + II, maks 700. Yuvarlaqlaşdırma 0.1.
// DÜZƏLİŞ (sentyabr 2026): əmsallar DİM-in rəsmi düsturuna qaytarıldı. Bu faylda əvvəl
//   tədris dili 100/50, riyaziyyat 100/25, xarici dil 22 qapalı yazılmışdı — orijinal dizayn
//   faylında isə 5/2, 25/8 və 23 idi. Nəticədə səhvsiz iş 300 yox, 277.3 alırdı.
//   Bölən = maksimal xam bal (qapalı×1 + kod×1 + yazılı×2): 40, 32, 37 → hər fənn tam 100.
const round1 = (x) => Math.round(x * 10) / 10;
const STAGE1 = {
  az:   { label:'Tədris dili', closed:20, coded:0, written:10, nb:(c,k,w) => (100/40)*(2*w + c) },
  math: { label:'Riyaziyyat',  closed:13, coded:5, written:7,  nb:(c,k,w) => (100/32)*(2*w + k + c) },
  eng:  { label:'Xarici dil',  closed:23, coded:0, written:7,  nb:(c,k,w) => (100/37)*(2*w + c) }
};
const STAGE1_MAX = 300;
const STAGE2 = { closed:22, coded:5, written:3, max:400 };
function nbStage1(subj, c, k, w) { const f = STAGE1[subj]; return f ? round1(Math.min(100, Math.max(0, f.nb(c, k, w)))) : 0; }
// dq=qapalı düz, yq=qapalı SƏHV, dkod=kod açıq düz, dw=yazılı bal cəmi (0..3)
function nbStage2(dq, yq, dkod, dw) {
  let NBq = (100/33) * (dq - yq/4); if (NBq < 0) NBq = 0;
  const NBa = (100/33) * (dkod + 2*dw);
  return round1(NBq + NBa);
}
const GROUPS = [
  { id:'g1rk', label:'I qrup (RK)', subjects:[{id:'math',w:1.5},{id:'physics',w:1.5},{id:'chemistry',w:1}] },
  { id:'g1ri', label:'I qrup (Rİ)', subjects:[{id:'math',w:1.5},{id:'informatics',w:1},{id:'physics',w:1.5}] },
  { id:'g2',   label:'II qrup',     subjects:[{id:'math',w:1.5},{id:'geography',w:1.5},{id:'history',w:1}] },
  { id:'g3dt', label:'III qrup (DT)', subjects:[{id:'azlang',w:1.5},{id:'history',w:1.5},{id:'literature',w:1}] },
  { id:'g3tc', label:'III qrup (TC)', subjects:[{id:'azlang',w:1.5},{id:'geography',w:1},{id:'history',w:1.5}] },
  { id:'g4',   label:'IV qrup',     subjects:[{id:'biology',w:1.5},{id:'chemistry',w:1.5},{id:'physics',w:1}] }
];
const TOTAL_MAX = 700;

/* ---- Universal export: brauzerdə window.AbtrDIM, Node-da module.exports.
   Formullar yuxarıda olduğu kimi qalır — DƏYİŞMƏ. ---- */
var AbtrDIM = { round1, STAGE1, STAGE1_MAX, STAGE2, GROUPS, TOTAL_MAX, nbStage1, nbStage2 };
if (typeof window !== 'undefined') window.AbtrDIM = AbtrDIM;
if (typeof module !== 'undefined' && module.exports) module.exports = AbtrDIM;
