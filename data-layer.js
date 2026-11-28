// One-time demo reset (seed v3): platform now has exactly two real users (Məcid Bağırov / Xəzər Bağırlı)
// Backend rejimində (abtr-backend.js qoşulubsa) seed serverdədir — lokal reset atlanır.
// QORUMA: məzmunlu açarlar (müəllim bankı/paketləri, admin paketləri, nəticələr) backend bir
// an əlçatmaz olanda (lokal rejim) silinirdi — tək-fənn sınaqları bu səbəbdən itirdi. İndi bu
// açarlar YALNIZ boş/demo olduqda silinir; real data varsa toxunulmur. Sessiya açarları isə
// təhlükəsiz təmizlənir (girişdə bərpa olunur).
try {
  if (!window.__ABTR_REMOTE && window.localStorage && localStorage.getItem('abtr_seed_v') !== '3') {
    ['abtr_user_teacher', 'abtr_user_student', 'abt-reg'].forEach(function (k) { localStorage.removeItem(k); });
    var _rmIfEmpty = function (k, hasReal) {
      var raw = null; try { raw = localStorage.getItem(k); } catch (e) { return; }
      if (raw) { try { if (hasReal(JSON.parse(raw))) return; } catch (e) { return; } } /* parse olmursa — toxunma */
      try { localStorage.removeItem(k); } catch (e) {}
    };
    var _tReal = function (t) { return !!(t && ((t.tQBank && t.tQBank.length) || (t.tPkgs && t.tPkgs.length) || (t.qbList && t.qbList.length) || (t.hwList && t.hwList.length))); };
    _rmIfEmpty('abtr_teacher', function (o) { if (!o || typeof o !== 'object') return false; if (_tReal(o)) return true; return Object.keys(o).some(function (e) { return _tReal(o[e]); }); });
    _rmIfEmpty('abtr_admin', function (o) { return !!(o && typeof o === 'object' && ((o.admPkgs && o.admPkgs.length) || (o.adminMats && o.adminMats.length))); });
    _rmIfEmpty('abtr_results', function (o) { return (Array.isArray(o) && o.length > 0) || (o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length > 0); });
    localStorage.setItem('abtr_seed_v', '3');
  }
} catch (e) {}
// Migration: strip invented team/news entries from any persisted admin blob
try { var _a = localStorage.getItem('abtr_admin'); if (_a) { var _o = JSON.parse(_a);
  if (_o && (_o.leadTeam || _o.adminTeam || _o.adminNews)) {
    _o.leadTeam = []; delete _o.adminTeam;
    if (Array.isArray(_o.adminNews)) _o.adminNews = _o.adminNews.filter(function(n){ return !/120 yeni sual/.test(n.textAz||''); });
    localStorage.setItem('abtr_admin', JSON.stringify(_o));
  } } } catch(e) {}
/* =========================================================================
   Abituriyent Platform — Mərkəzi Data Layer (database-ready)
   -------------------------------------------------------------------------
   UI heç vaxt birbaşa storage-a toxunmur: bütün oxu/yazı bu adapterdən keçir.
   Backend-ə keçid (Supabase / PostgreSQL / Firebase / REST) üçün YALNIZ bu
   faylın adapteri dəyişdirilir — UI, formalar, dashboard-lar dəyişmir.

   SXEM (mock data real DB cədvəllərinə uyğundur):
     results        abtr_results        [{user,name,sid,role,pkg,pkgId,pkgNo,attempt,stage,group,
                                          subjects:{subj:{c,w,t}},topicMiss:[{topic,subj}],
                                          total,answered,correct,wrong,dim,dimMax,secs,date}]
     studentState   abtr_user_student   {profil, abunəlik, pkgProgress, ownedPkgs, ...}
     teacherState   abtr_teacher        {tQBank, tPkgs=admPkgs, qbList, hwList, tRemoved, ...}
     adminState     abtr_admin          {adminQList, admPkgs, adminMats, adminBlog, adminTeam,
                                          adminNews, admPlans, admExpenses, ...}
     registrations  abt-reg             [{firstName,lastName,email,role,gender,group,teacherCode,...}]
     examPaused     abtr_examPaused     yarımçıq imtahan snapshot-u (bərpa üçün)
     examDone       abtr_examDone       {pkgId:true}
     taskDone/hwDone/hwSeen             tapşırıq statusları
   ========================================================================= */
(function () {
  'use strict';

  /* ---- Storage adapter (hazırda localStorage; backend üçün bunu əvəz et) ---- */
  var LocalAdapter = {
    getItem: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    setItem: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    removeItem: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  /* Sinxron fasad — UI-dəki bütün çağırışlar buradan keçir (choke point).
     abtr-backend.js artıq write-through cache adapteri qurubsa, ona toxunmuruq;
     əks halda (file:// və ya server yoxdur) localStorage rejimi işləyir. */
  if (!window.AbtrDB) window.AbtrDB = LocalAdapter;

  /* ---- Entity açarları ---- */
  var KEYS = {
    results: 'abtr_results',
    studentState: 'abtr_user_student',
    teacherState: 'abtr_teacher',
    adminState: 'abtr_admin',
    registrations: 'abt-reg',
    examPaused: 'abtr_examPaused',
    examDone: 'abtr_examDone',
    taskDone: 'abtr_taskDone',
    hwDone: 'abtr_hwDone',
    hwSeen: 'abtr_hwSeen'
  };

  function readJSON(key, fallback) {
    var raw = window.AbtrDB.getItem(key);
    if (raw === null || raw === undefined) return fallback;
    try { return JSON.parse(raw); } catch (e) { return fallback; }
  }
  function writeJSON(key, val) { window.AbtrDB.setItem(key, JSON.stringify(val)); }

  /* ---- Async repository API (gələcək DB üçün hazır imza) ----
     Bütün funksiyalar Promise qaytarır — API/DB-yə keçid imzaları dəyişmir. */
  function repo(key, fallback) {
    return {
      list: function () { return Promise.resolve(readJSON(KEYS[key], fallback)); },
      get: function (id) {
        return Promise.resolve((readJSON(KEYS[key], []) || []).find(function (x) { return x && x.id === id; }) || null);
      },
      save: function (val) { writeJSON(KEYS[key], val); return Promise.resolve(val); },
      create: function (item) {
        var arr = readJSON(KEYS[key], []); arr.push(item); writeJSON(KEYS[key], arr);
        return Promise.resolve(item);
      },
      update: function (id, patch) {
        var arr = readJSON(KEYS[key], []).map(function (x) { return (x && x.id === id) ? Object.assign({}, x, patch) : x; });
        writeJSON(KEYS[key], arr); return Promise.resolve(true);
      },
      remove: function (id) {
        writeJSON(KEYS[key], readJSON(KEYS[key], []).filter(function (x) { return !x || x.id !== id; }));
        return Promise.resolve(true);
      }
    };
  }

  window.AbtrData = {
    keys: KEYS,
    /* entity repositories */
    results: repo('results', []),
    registrations: repo('registrations', []),
    studentState: { get: function () { return Promise.resolve(readJSON(KEYS.studentState, {})); }, save: function (v) { writeJSON(KEYS.studentState, v); return Promise.resolve(v); } },
    teacherState: { get: function () { return Promise.resolve(readJSON(KEYS.teacherState, {})); }, save: function (v) { writeJSON(KEYS.teacherState, v); return Promise.resolve(v); } },
    adminState: { get: function () { return Promise.resolve(readJSON(KEYS.adminState, {})); }, save: function (v) { writeJSON(KEYS.adminState, v); return Promise.resolve(v); } },
    /* AI axını: AI → data layer → UI (AI nəticəsi əvvəl bazaya yazılır) */
    aiQuestions: {
      ingest: function (questions, bankKey) {
        var state = readJSON(KEYS[bankKey === 'teacher' ? 'teacherState' : 'adminState'], {});
        var bank = state.adminQList || state.tQBank || [];
        (questions || []).forEach(function (q) { bank.push(q); });
        if (bankKey === 'teacher') state.tQBank = bank; else state.adminQList = bank;
        writeJSON(KEYS[bankKey === 'teacher' ? 'teacherState' : 'adminState'], state);
        return Promise.resolve(bank.length);
      }
    },
    /* auth: rollar (admin/teacher/student) — Supabase/Firebase Auth-a keçid üçün imza */
    auth: {
      currentUser: function () {
        var regs = readJSON(KEYS.registrations, []);
        return Promise.resolve(regs.length ? regs[regs.length - 1] : null);
      },
      register: function (user) {
        var regs = readJSON(KEYS.registrations, []); regs.push(user); writeJSON(KEYS.registrations, regs);
        return Promise.resolve(user);
      }
    }
  };
})();


/* ===================== ABUNƏLİK SİSTEMİ (AbtrSub) =====================
   Mərkəzi entitlement qatı — hər üç panel yalnız buradan oxuyur/yazır.
   Planlar admin paneldən idarə olunur (abtr_subPlans), heç nə hardcode deyil. */
(function(){
  var DB = window.AbtrDB || window.localStorage;
  var K = { plans:'abtr_subPlans', subs:'abtr_subs', pays:'abtr_payTx', audit:'abtr_subAudit' };
  function rd(k, d){ try { var v = JSON.parse(DB.getItem(k)||'null'); return v==null ? d : v; } catch(e){ return d; } }
  function wr(k, v){ try { DB.setItem(k, JSON.stringify(v)); } catch(e){} }

  var DEFAULT_PLANS = [
    { code:'student_silver', name:'Student Silver', role:'student', tier:'silver', price:12, currency:'AZN', interval:'monthly', active:true, sort:1, trialDays:0,
      desc:'AI-sız aylıq paket — abunəliyə daxil sınaqlara pulsuz giriş',
      features:['exam_access','standard_analytics','leaderboard','materials'] },
    { code:'student_gold', name:'Student Gold', role:'student', tier:'gold', price:25, currency:'AZN', interval:'monthly', active:true, sort:2, trialDays:0,
      desc:'AI daxil premium paket — analiz, tövsiyə, study plan',
      features:['exam_access','standard_analytics','leaderboard','materials','ai_analysis','ai_recommendations','ai_study_plan','ai_chat'] },
    { code:'teacher_silver', name:'Teacher Silver', role:'teacher', tier:'silver', price:20, currency:'AZN', interval:'monthly', active:true, sort:3, trialDays:0,
      desc:'AI-sız müəllim paketi — sual bankı, imtahan yaratma, analitika',
      features:['question_bank','exam_builder','student_management','group_management','teacher_analytics','reports','payments_tracking'] },
    { code:'teacher_gold', name:'Teacher Gold', role:'teacher', tier:'gold', price:39, currency:'AZN', interval:'monthly', active:true, sort:4, trialDays:0,
      desc:'Silver + bütün AI müəllim funksiyaları',
      features:['question_bank','exam_builder','student_management','group_management','teacher_analytics','reports','payments_tracking','ai_question_generator','ai_teacher_analytics','ai_result_comments','ai_class_analysis'] }
  ];
  /* seed / merge: admin dəyişiklikləri qorunur, yeni default planlar əlavə olunur */
  (function seed(){ var cur = rd(K.plans, null);
    if (!cur || !cur.length) { wr(K.plans, DEFAULT_PLANS); return; }
    var codes = cur.map(function(p){return p.code;});
    var add = DEFAULT_PLANS.filter(function(p){ return codes.indexOf(p.code)<0; });
    if (add.length) wr(K.plans, cur.concat(add));
  })();

  function iso(d){ return d.toISOString(); }
  function addMonth(d){ var x=new Date(d); x.setMonth(x.getMonth()+1); return x; }

  window.AbtrSub = {
    /* ---- planlar ---- */
    plans: function(role){ var all = rd(K.plans, []).slice().sort(function(a,b){return (a.sort||0)-(b.sort||0);});
      return role ? all.filter(function(p){ return p.role===role; }) : all; },
    plan: function(code){ return rd(K.plans, []).find(function(p){ return p.code===code; }) || null; },
    updatePlan: function(code, patch, adminId){ var all = rd(K.plans, []);
      var old = all.find(function(p){return p.code===code;});
      wr(K.plans, all.map(function(p){ return p.code===code ? Object.assign({}, p, patch) : p; }));
      this._audit(adminId||'admin', code, 'plan_update', old, patch); },
    createPlan: function(plan, adminId){ plan = plan || {}; var all = rd(K.plans, []);
      var code = plan.code || ('plan_' + Date.now().toString(36));
      if (all.some(function(p){ return p.code===code; })) return { ok:false, err:'exists' };
      var np = { code:code, name:plan.name||'Yeni plan', role:plan.role||'student',
        tier:plan.tier||'silver', price:Number(plan.price)||0, currency:plan.currency||'AZN',
        interval:plan.interval||'monthly', active:plan.active!==false,
        sort:(all.reduce(function(m,p){ return Math.max(m, p.sort||0); }, 0) + 1),
        trialDays:Number(plan.trialDays)||0, desc:plan.desc||'', features:(plan.features||[]).slice() };
      wr(K.plans, all.concat([np]));
      this._audit(adminId||'admin', code, 'plan_create', null, np);
      return { ok:true, plan:np }; },
    /* Planı silmək abunəçilərin TARİXÇƏSİNƏ toxunmur: abtr_subs-də hər abunə
       öz planCode + priceAtStart snapshot-unu saxlayır. */
    deletePlan: function(code, adminId){ var all = rd(K.plans, []);
      var old = all.find(function(p){ return p.code===code; });
      if (!old) return { ok:false, err:'not_found' };
      wr(K.plans, all.filter(function(p){ return p.code!==code; }));
      this._audit(adminId||'admin', code, 'plan_delete', old, null);
      return { ok:true }; },

    /* ---- abunəliklər ---- */
    _subs: function(){ return rd(K.subs, {}); },
    get: function(email){ if(!email) return null;
      var s = this._subs()[String(email).toLowerCase()] || null;
      if (!s) return null;
      /* müddət bitibsə statusu yenilə (lazy expire job) */
      if (s.status==='active' && s.periodEnd && new Date(s.periodEnd) < new Date()) {
        s.status='expired'; this._put(email, s);
      }
      return s; },
    isActive: function(email){ var s=this.get(email); return !!(s && s.status==='active'); },
    activePlan: function(email){ var s=this.get(email); if(!s || s.status!=='active') return null; return this.plan(s.planCode); },
    _put: function(email, sub){ var all=this._subs(); all[String(email).toLowerCase()]=sub; wr(K.subs, all); },

    /* satın alma / upgrade / downgrade — demo ödəniş dərhal uğurlu sayılır,
       real provider qoşulanda yalnız bu funksiyalar dəyişir */
    subscribe: function(email, planCode, meta){ var p=this.plan(planCode); if(!p || !p.active) return { ok:false, err:'plan_inactive' };
      var now=new Date(); var cur=this.get(email);
      var sub = { planCode:planCode, priceAtStart:Number(p.price)||0, currency:p.currency||'AZN', status:'active', startedAt:(cur&&cur.startedAt)||iso(now),
        periodStart:iso(now), periodEnd:iso(addMonth(now)), cancelAtPeriodEnd:false, cancelledAt:null,
        prevPlan:(cur&&cur.status==='active'&&cur.planCode!==planCode)?cur.planCode:null, nextPlan:null };
      this._put(email, sub);
      this.pay(email, { type:'subscription', label:p.name+' — aylıq abunə', amount:p.price, status:'ok', meta:meta||null });
      return { ok:true, sub:sub }; },
    /* Gold→Silver: növbəti dövrdə qüvvəyə minir */
    scheduleDowngrade: function(email, planCode){ var s=this.get(email); if(!s||s.status!=='active') return { ok:false };
      s.nextPlan=planCode; this._put(email, s); return { ok:true, sub:s }; },
    cancel: function(email){ var s=this.get(email); if(!s||s.status!=='active') return { ok:false };
      s.cancelAtPeriodEnd=true; s.cancelledAt=iso(new Date()); this._put(email, s); return { ok:true, sub:s }; },
    resume: function(email){ var s=this.get(email); if(!s) return { ok:false };
      s.cancelAtPeriodEnd=false; s.cancelledAt=null; this._put(email, s); return { ok:true, sub:s }; },
    adminSet: function(email, patch, adminId){ var s=this.get(email)||{}; var old=Object.assign({},s);
      var ns=Object.assign({}, s, patch); this._put(email, ns);
      this._audit(adminId||'admin', email, 'sub_admin_edit', old, patch); return ns; },

    /* ---- entitlement ---- */
    hasFeature: function(email, feature){ var p=this.activePlan(email); if(!p) return false;
      var s=this.get(email);
      /* cancel-at-period-end müddət bitənə qədər açıq qalır — status onsuz da active */
      return (p.features||[]).indexOf(feature)>=0; },
    tier: function(email){ var p=this.activePlan(email); return p ? p.tier : null; },
    role: function(email){ var p=this.activePlan(email); return p ? p.role : null; },

    /* imtahan paketinə giriş: 1) pulsuz 2) satın alınıb 3) abunəliyə daxildir 4) ödənişli */
    examAccess: function(email, pkg, purchasedIds){ var price=Number(pkg && pkg.price)||0;
      if (!pkg) return { hasAccess:false };
      if (pkg.isFree || price<=0) return { hasAccess:true, source:'free', subscriptionIncluded:false };
      if ((purchasedIds||[]).indexOf(pkg.id)>=0) return { hasAccess:true, source:'purchase', subscriptionIncluded:false };
      var p=this.activePlan(email);
      if (p && p.role==='student' && (p.features||[]).indexOf('exam_access')>=0) {
        var inc = p.tier==='gold' ? (pkg.goldAccess!==false) : (pkg.silverAccess===true);
        if (inc) return { hasAccess:true, source:'subscription', subscriptionIncluded:true, price:price };
      }
      return { hasAccess:false, source:null, price:price, subscriptionIncluded:false }; },

    /* ---- ödəniş tarixçəsi ---- */
    pay: function(email, tx){ var all=rd(K.pays, []);
      var rec = Object.assign({ id:'tx'+Date.now()+Math.floor(Math.random()*1e4), user:String(email).toLowerCase(), date:iso(new Date()) }, tx);
      all.unshift(rec); wr(K.pays, all.slice(0,500));
      try { if (window.AbtrEarn) window.AbtrEarn.onPayment(rec); } catch(e){} },
    payments: function(email){ var all=rd(K.pays, []);
      return email ? all.filter(function(t){ return t.user===String(email).toLowerCase(); }) : all; },
    /* geri qaytarma: orijinal əməliyyat silinmir, yeni mənfi yazı yaranır */
    refund: function(paymentId, reason, adminId, partialAmount){ var all=rd(K.pays, []);
      var src=all.find(function(t){ return t.id===paymentId; });
      if (!src || src.refunded) return { ok:false, err:'not_found_or_refunded' };
      var full = Math.abs(Number(src.amount)||0);
      var amt = (partialAmount!=null && Number(partialAmount)>0) ? Math.min(Number(partialAmount), full) : full;
      var isPartial = amt < full;
      src.refunded=true; src.refundedAt=iso(new Date()); src.refundPartial=isPartial; src.refundAmount=amt;
      all.unshift({ id:'rf'+Date.now()+Math.floor(Math.random()*1e4), user:src.user, date:iso(new Date()),
        type:src.type, label:(isPartial?'Qismən refund — ':'Refund — ')+(src.label||''), amount:-amt,
        status:'refunded', refundOf:paymentId, partial:isPartial, reason:reason||'' });
      wr(K.pays, all.slice(0,500));
      var revd = window.AbtrEarn ? window.AbtrEarn.reverseByPayment(paymentId, reason) : [];
      this._audit(adminId||'admin', src.user, 'refund', { paymentId:paymentId, amount:src.amount }, { reason:reason||'', commissionsReversed:revd.length });
      /* abunəlik refund-u abunəliyi dayandırır (yalnız tam refund) */
      if (src.type==='subscription' && !isPartial) { var s=this.get(src.user);
        if (s && s.status==='active') { s.status='refunded'; s.cancelledAt=iso(new Date()); this._put(src.user, s); } }
      return { ok:true, reversed:revd }; },

    /* ---- statistika (admin) ---- */
    stats: function(){ var subs=this._subs(); var out={ active:0, mrr:0, byTier:{silver:0,gold:0}, byRole:{student:0,teacher:0}, cancelling:0, expired:0, rows:[] };
      var self=this;
      Object.keys(subs).forEach(function(em){ var s=subs[em]; var p=self.plan(s.planCode); if(!p) return;
        var active = s.status==='active' && (!s.periodEnd || new Date(s.periodEnd)>=new Date());
        if (active) { out.active++; out.mrr+=(s.priceAtStart!=null?Number(s.priceAtStart):Number(p.price))||0; out.byTier[p.tier]=(out.byTier[p.tier]||0)+1; out.byRole[p.role]=(out.byRole[p.role]||0)+1; if(s.cancelAtPeriodEnd) out.cancelling++; }
        else if (s.status==='expired') out.expired++;
        out.rows.push({ email:em, plan:p.name, code:p.code, tier:p.tier, role:p.role, startedAt:s.startedAt||null, price:(s.priceAtStart!=null?Number(s.priceAtStart):Number(p.price))||0, status:(active?'active':s.status), periodEnd:s.periodEnd, cancelAtPeriodEnd:!!s.cancelAtPeriodEnd }); });
      return out; },
    _audit: function(admin, target, action, oldV, newV){ var a=rd(K.audit, []);
      a.unshift({ admin:admin, target:target, action:action, oldValue:oldV||null, newValue:newV||null, at:iso(new Date()) }); wr(K.audit, a.slice(0,200)); },
    audit: function(){ return rd(K.audit, []); }
  };
})();



/* =========================================================================
   AbtrMod — mərkəzi moderasiya reyestri (bloklama / silinmə)
   Admin paneldə edilən silmə/bloklama bütün panellərə təsir edir.
   ========================================================================= */
/* =========================================================================
   AbtrAudit — mərkəzi admin əməliyyat jurnalı (logAdminAction ekvivalenti)
   Bütün modullar bura yazır; AbtrSub._audit da eyni stora yönləndirilir.
   ========================================================================= */
window.AbtrAudit = (function(){
  var S = function(){ return window.AbtrDB || localStorage; };
  var K = 'abtr_subAudit';
  function rd(){ try { var v = JSON.parse(S().getItem(K)||'[]'); return Array.isArray(v)?v:[]; } catch(e){ return []; } }
  /* PART 23: zəngin sahələr (opts) + id + status; tarixçə qorunur (cap 10000).
     Geri-uyumlu: köhnə log(admin,action,module,target,oldV,newV) işləyir. */
  function uid(){ return 'au'+Date.now().toString(36)+Math.floor(Math.random()*1e6).toString(36); }
  return {
    log: function(admin, action, module, target, oldV, newV, opts){ var a = rd(); var o = (opts&&typeof opts==='object')?opts:{};
      a.unshift({ id:uid(), admin:admin||'admin', actorName:o.actorName||null,
        actorEmail:o.actorEmail||((typeof admin==='string'&&admin.indexOf('@')>0)?admin:null),
        role:o.role||null,
        action:action, module:module||'', target:target||'',
        targetType:o.targetType||null, targetId:o.targetId||null, targetName:o.targetName||null,
        status:o.status||'success', oldValue:oldV||null, newValue:newV||null,
        details:o.details||null, meta:o.meta||null, at:new Date().toISOString() });
      try { S().setItem(K, JSON.stringify(a.slice(0,10000))); } catch(e){} },
    list: function(){ return rd(); }
  };
})();

/* =========================================================================
   AbtrQReport — sual report sistemi (tələbə/müəllim səhv sualı bildirir)
   ========================================================================= */
window.AbtrQReport = (function(){
  var S = function(){ return window.AbtrDB || localStorage; };
  var K = 'abtr_qReports';
  function rd(){ try { var v = JSON.parse(S().getItem(K)||'[]'); return Array.isArray(v)?v:[]; } catch(e){ return []; } }
  function wr(v){ try { S().setItem(K, JSON.stringify(v.slice(0,300))); } catch(e){} }
  return {
    REASONS: [
      { id:'wrong_answer', az:'Düzgün cavab səhvdir' },
      { id:'unclear', az:'Sual anlaşılmır' },
      { id:'typo', az:'Yazı səhvi (typo)' },
      { id:'duplicate', az:'Təkrar sualdır' },
      { id:'off_topic', az:'Mövzuya uyğun deyil' },
      { id:'image', az:'Şəkil problemi' },
      { id:'other', az:'Digər' } ],
    add: function(rep){ var a = rd();
      a.unshift({ id:'qr'+Date.now()+Math.floor(Math.random()*1e3),
        qText:(rep.qText||'').slice(0,200), subj:rep.subj||'', topic:rep.topic||'',
        pkg:rep.pkg||'', reason:rep.reason||'other', note:(rep.note||'').slice(0,300),
        by:rep.by||'', byName:rep.byName||'', role:rep.role||'student',
        target:rep.target||'admin', tCode:rep.tCode||'', kind:rep.kind||'exam',
        status:'open', at:new Date().toISOString() });
      wr(a); return a[0]; },
    list: function(){ return rd(); },
    openCount: function(){ return rd().filter(function(r){ return r.status==='open'; }).length; },
    resolve: function(id, status, admin, note){ var a = rd();
      a.forEach(function(r){ if (r.id===id) { r.status=status; r.resolvedAt=new Date().toISOString(); r.resolvedBy=admin||'admin'; r.adminNote=note||''; } });
      wr(a);
      try { window.AbtrAudit && window.AbtrAudit.log(admin||'admin','question_report_'+status,'moderation',id,null,{note:note||''}); } catch(e){} }
  };
})();

window.AbtrMod = (function(){
  var S = function(){ return window.AbtrDB || localStorage; };
  var K = 'abtr_moderation';
  function rd(){ try { var o = JSON.parse(S().getItem(K)||'{}'); return (o&&typeof o==='object')?o:{}; } catch(e){ return {}; } }
  function wr(o){ try { S().setItem(K, JSON.stringify(o)); } catch(e){} }
  function norm(e){ return String(e||'').trim().toLowerCase(); }
  function list(k){ var o=rd(); return Array.isArray(o[k])?o[k]:[]; }
  function logA(action, email, meta){ try { window.AbtrAudit && window.AbtrAudit.log((meta&&meta.by)||'admin', action, 'moderation', email, null, meta||null); } catch(e){} }
  function put(k, email, on, meta){ var o=rd(); var a=Array.isArray(o[k])?o[k]:[]; var em=norm(email); if(!em) return;
    if (on) { if (a.indexOf(em)<0) a.push(em); } else { a = a.filter(function(x){ return x!==em; }); }
    o[k]=a;
    o.meta = o.meta || {}; o.meta[em] = Object.assign({}, o.meta[em], meta||{}, { at:new Date().toISOString() });
    wr(o); }
  return {
    /* tələbə */
    blockStudent: function(email, by, reason){ put('stuBlocked', email, true, { by:by, reason:reason, action:'block' }); logA('student_block', email, {by:by, reason:reason}); },
    unblockStudent: function(email){ put('stuBlocked', email, false); logA('student_unblock', email, null); },
    deleteStudent: function(email, by, reason){ put('stuDeleted', email, true, { by:by, reason:reason, action:'delete' }); this.wipeStudentData(email); logA('student_delete', email, {by:by, reason:reason}); },
    restoreStudent: function(email){ put('stuDeleted', email, false); },
    /* müəllim */
    blockTeacher: function(email, by, reason){ put('tchBlocked', email, true, { by:by, reason:reason, action:'block' }); logA('teacher_block', email, {by:by, reason:reason}); },
    unblockTeacher: function(email){ put('tchBlocked', email, false); logA('teacher_unblock', email, null); },
    deleteTeacher: function(email, by, reason){ put('tchDeleted', email, true, { by:by, reason:reason, action:'delete' }); logA('teacher_delete', email, {by:by, reason:reason}); },
    restoreTeacher: function(email){ put('tchDeleted', email, false); },
    /* sorğular */
    isBlocked: function(email){ var em=norm(email); return list('stuBlocked').indexOf(em)>=0 || list('tchBlocked').indexOf(em)>=0; },
    isDeleted: function(email){ var em=norm(email); return list('stuDeleted').indexOf(em)>=0 || list('tchDeleted').indexOf(em)>=0; },
    statusOf: function(email){ var em=norm(email);
      if (list('stuDeleted').indexOf(em)>=0 || list('tchDeleted').indexOf(em)>=0) return 'deleted';
      if (list('stuBlocked').indexOf(em)>=0 || list('tchBlocked').indexOf(em)>=0) return 'blocked';
      return 'active'; },
    metaOf: function(email){ var o=rd(); return (o.meta||{})[norm(email)] || null; },
    blockedStudents: function(){ return list('stuBlocked'); },
    deletedStudents: function(){ return list('stuDeleted'); },
    blockedTeachers: function(){ return list('tchBlocked'); },
    deletedTeachers: function(){ return list('tchDeleted'); },
    /* silinmiş tələbənin datalarını sıfırla */
    wipeStudentData: function(email){ var em=norm(email); var s=S();
      try { var r = JSON.parse(s.getItem('abtr_results')||'[]');
        if (Array.isArray(r)) s.setItem('abtr_results', JSON.stringify(r.filter(function(x){ return norm(x.user)!==em; }))); } catch(e){}
      ['abtr_examPaused','abtr_examDone','abtr_taskDone','abtr_hwDone','abtr_hwSeen'].forEach(function(k){ try { s.removeItem(k); } catch(e){} });
      try { var subs = JSON.parse(s.getItem('abtr_subs')||'{}'); if (subs && subs[em]) { delete subs[em]; s.setItem('abtr_subs', JSON.stringify(subs)); } } catch(e){}
      try { var st = JSON.parse(s.getItem('abtr_user_student')||'null');
        if (st && norm(st.email)===em) s.removeItem('abtr_user_student'); } catch(e){} }
  };
})();

/* ===================== MÜƏLLİM GƏLİR / TƏRƏFDAŞLIQ (AbtrEarn) =====================
   Komissiya ledger sistemi — pilləli faizlər, pending→available, payout, referral.
   Tier-lər və parametrlər admin idarəsindədir (hardcode yox). */
(function(){
  var DB = window.AbtrDB || window.localStorage;
  var K = { tiers:'abtr_commTiers', set:'abtr_commSettings', ledger:'abtr_commTx', payouts:'abtr_payouts', map:'abtr_stuTeacher', audit:'abtr_subAudit' };
  function rd(k,d){ try { var v=JSON.parse(DB.getItem(k)||'null'); return v==null?d:v; } catch(e){ return d; } }
  function wr(k,v){ try { DB.setItem(k, JSON.stringify(v)); } catch(e){} }
  function iso(d){ return d.toISOString(); }
  var DEF_TIERS = [
    { id:'starter', name:'Starter', min:1, max:9, pct:10, active:true, sort:1 },
    { id:'growth',  name:'Growth',  min:10, max:24, pct:12, active:true, sort:2 },
    { id:'pro',     name:'Pro',     min:25, max:49, pct:15, active:true, sort:3 },
    { id:'partner', name:'Partner', min:50, max:99, pct:20, active:true, sort:4 },
    { id:'elite',   name:'Elite',   min:100, max:null, pct:25, active:true, sort:5 }
  ];
  var DEF_SET = { holdDays:14, minPayout:20, eligible:{ subscription:true, exam:true } };
  /* Bu açarlar SERVER rejimində serverə aiddir:
       abtr_commTiers / abtr_commSettings — yalnız admin yaza bilər,
       abtr_stuTeacher — yalnız server yazır (təsdiq axını).
     Hər panel yüklənəndə onları seed etməyə çalışırdıq; server haqlı olaraq
     rədd edirdi və istifadəçi «Bəzi dəyişikliklər qəbul edilmədi…» görürdü.
     Üstəlik seed sabit demo bağlantısını (Xəzər → Məcid) canlı bazaya
     yazmağa cəhd edirdi. Seed yalnız OFFLINE/demo rejimdə qalır. */
  var REMOTE = (typeof window !== 'undefined' && window.__ABTR_REMOTE === true);
  if (!REMOTE) {
    if (!rd(K.tiers, null)) wr(K.tiers, DEF_TIERS);
    if (!rd(K.set, null)) wr(K.set, DEF_SET);
    /* tələbə→müəllim bağlantısı (referral/kodla qeydiyyat). Seed: Xəzər → Məcid */
    if (!rd(K.map, null)) wr(K.map, { 'abituriyent@abituriyent.az':'muellim@abituriyent.az' });
  }

  window.AbtrEarn = {
    tiers: function(){ return rd(K.tiers, DEF_TIERS).filter(function(t){return t.active!==false;}).sort(function(a,b){return a.sort-b.sort;}); },
    setTiers: function(t){ wr(K.tiers, t); },
    settings: function(){ return Object.assign({}, DEF_SET, rd(K.set, {})); },
    setSettings: function(p){ wr(K.set, Object.assign(this.settings(), p)); },
    teacherOf: function(stuEmail){ var m=rd(K.map, {}); return m[String(stuEmail).toLowerCase()] || null; },
    linkStudent: function(stuEmail, teacherEmail){ var m=rd(K.map, {}); m[String(stuEmail).toLowerCase()]=String(teacherEmail).toLowerCase(); wr(K.map, m); },
    studentsOf: function(teacherEmail){ var m=rd(K.map, {}); var t=String(teacherEmail).toLowerCase();
      return Object.keys(m).filter(function(s){ return m[s]===t; }); },
    referralCode: function(teacherEmail){ var t=String(teacherEmail).toLowerCase();
      var h=0; for(var i=0;i<t.length;i++) h=(h*31+t.charCodeAt(i))%9973;
      var nm=t.split('@')[0].replace(/[^a-z]/g,'').toUpperCase().slice(0,6)||'TEACH';
      return nm+String(1000+h%9000); },

    _ledger: function(){ return rd(K.ledger, []); },
    _wrL: function(l){ wr(K.ledger, l); },
    /* aktiv ödəniş edən unikal tələbələr: aktiv abunə VƏ YA son 30 gündə uğurlu birdəfəlik alış */
    activePayingStudents: function(teacherEmail){ var self=this; var out={};
      this.studentsOf(teacherEmail).forEach(function(st){
        var sub = window.AbtrSub && window.AbtrSub.get(st);
        var subActive = !!(sub && sub.status==='active');
        var pays = window.AbtrSub ? window.AbtrSub.payments(st) : [];
        var recent = pays.filter(function(p){ return p.type==='exam' && Number(p.amount)>0 && (Date.now()-new Date(p.date).getTime())<30*864e5; });
        if (subActive || recent.length) { var last = pays.filter(function(p){return Number(p.amount)>0;})[0];
          out[st] = { email:st, subActive:subActive, lastPay:last?last.date:null,
            lastType: subActive ? (((window.AbtrSub.activePlan(st)||{}).tier==='gold')?'Gold abunə':'Silver abunə') : 'Paket' }; } });
      return Object.keys(out).map(function(k){ return out[k]; }); },
    tierOf: function(count){ var ts=this.tiers(); var cur=null;
      ts.forEach(function(t){ if (count>=t.min && (t.max==null || count<=t.max)) cur=t; });
      return cur; },
    currentRate: function(teacherEmail){ var n=this.activePayingStudents(teacherEmail).length;
      var t=this.tierOf(n); return { count:n, tier:t, pct:t?t.pct:0 }; },

    /* komissiya yaranması — ödəniş qeyd olunanda çağırılır (idempotent: payment id unikaldır) */
    onPayment: function(tx){ if (!tx || !(Number(tx.amount)>0) || tx.status!=='ok') return;
      var set=this.settings();
      if (tx.type==='subscription' && !set.eligible.subscription) return;
      if (tx.type==='exam' && !set.eligible.exam) return;
      if (tx.type!=='subscription' && tx.type!=='exam') return;
      var teacher=this.teacherOf(tx.user); if(!teacher) return;
      if (teacher===tx.user) return; /* öz hesabına komissiya yoxdur */
      var L=this._ledger();
      if (L.some(function(c){ return c.paymentId===tx.id; })) return; /* duplicate qadağası */
      var rate=this.currentRate(teacher);
      if (!rate.tier) return;
      var amt=Math.round(Number(tx.amount)*rate.pct)/100;
      var av=new Date(); av.setDate(av.getDate()+ (set.holdDays||14));
      L.unshift({ id:'c'+Date.now()+Math.floor(Math.random()*1e4), teacher:teacher, student:tx.user, paymentId:tx.id,
        paymentType:tx.type, label:tx.label||'', gross:Number(tx.amount), pct:rate.pct, amount:amt,
        status:'pending', availableAt:iso(av), createdAt:iso(new Date()) });
      this._wrL(L); },
    /* geriyə doldurma: link və ya sistem ödənişdən sonra yaranıbsa, köhnə ödənişləri emal et */
    backfill: function(teacherEmail){ var t=String(teacherEmail).toLowerCase(); var self=this;
      var pays = rd('abtr_payTx', []); var changed=false;
      pays.forEach(function(tx){ if (!tx.id) { tx.id='legacy_'+tx.user+'_'+tx.date; changed=true; } });
      if (changed) wr('abtr_payTx', pays);
      pays.forEach(function(tx){ if (self.teacherOf(tx.user)===t) self.onPayment(tx); }); },
    /* lazy: pending → available */
    _refresh: function(){ var L=this._ledger(); var ch=false;
      L.forEach(function(c){ if (c.status==='pending' && new Date(c.availableAt)<=new Date()) { c.status='available'; ch=true; } });
      if (ch) this._wrL(L); },
    commissions: function(teacherEmail){ this._refresh();
      var t=String(teacherEmail).toLowerCase();
      return this._ledger().filter(function(c){ return c.teacher===t; }); },
    /* ödəniş geri qaytarıldıqda həmin ödənişin komissiyasını geri döndər (audit izi qalır) */
    reverseByPayment: function(paymentId, reason){ var L=this._ledger(); var ch=false, out=[];
      L.forEach(function(c){ if (c.paymentId===paymentId && c.status!=='reversed') {
        if (c.status==='paid') { out.push({ id:c.id, blocked:true }); return; } /* ödənilmiş komissiya geri alınmır — düzəliş tələb olunur */
        c.status='reversed'; c.reversedAt=iso(new Date()); c.reverseReason=reason||'refund'; ch=true; out.push({ id:c.id, blocked:false }); } });
      if (ch) this._wrL(L);
      return out; },
    reverse: function(commId){ var L=this._ledger();
      L.forEach(function(c){ if (c.id===commId && c.status!=='paid') { c.status='reversed'; c.reversedAt=iso(new Date()); } });
      this._wrL(L); },
    balance: function(teacherEmail){ var cs=this.commissions(teacherEmail);
      var pend=0, avail=0, resv=0, paid=0, rev=0, life=0;
      cs.forEach(function(c){ if(c.status==='pending') pend+=c.amount;
        else if(c.status==='available') avail+=c.amount;
        else if(c.status==='reserved') resv+=c.amount;
        else if(c.status==='paid') paid+=c.amount;
        else if(c.status==='reversed') rev+=c.amount;
        if (c.status!=='reversed') life+=c.amount; });
      var r=(x)=>Math.round(x*100)/100;
      return { pending:r(pend), available:r(avail), reserved:r(resv), paid:r(paid), reversed:r(rev), lifetime:r(life) }; },
    monthEarned: function(teacherEmail){ var m=new Date().getMonth(), y=new Date().getFullYear();
      var s=0; this.commissions(teacherEmail).forEach(function(c){ var d=new Date(c.createdAt);
        if (c.status!=='reversed' && d.getMonth()===m && d.getFullYear()===y) s+=c.amount; });
      return Math.round(s*100)/100; },

    payouts: function(teacherEmail){ var t=String(teacherEmail).toLowerCase();
      return rd(K.payouts, []).filter(function(p){ return p.teacher===t; }); },
    requestPayout: function(teacherEmail){ var set=this.settings(); var b=this.balance(teacherEmail);
      if (b.available < (set.minPayout||20)) return { ok:false, err:'min' };
      var t=String(teacherEmail).toLowerCase();
      var all=rd(K.payouts, []);
      if (all.some(function(p){ return p.teacher===t && p.status==='pending'; })) return { ok:false, err:'pending_exists' };
      var amt=b.available;
      /* available komissiyaları REZERV et — 'paid' yalnız admin təsdiqindən sonra */
      var L=this._ledger(); var pid='po'+Date.now();
      L.forEach(function(c){ if (c.teacher===t && c.status==='available') { c.status='reserved'; c.payoutId=pid; } });
      this._wrL(L);
      all.unshift({ id:pid, teacher:t, amount:amt, status:'pending', requestedAt:iso(new Date()) });
      wr(K.payouts, all);
      return { ok:true, amount:amt }; },
    allPayouts: function(){ return rd(K.payouts, []); },
    setPayout: function(id, status, adminId){ var all=rd(K.payouts, []);
      all.forEach(function(p){ if (p.id===id) { p.status=status; p[status+'At']=iso(new Date()); p.adminId=adminId||'admin'; } });
      wr(K.payouts, all);
      /* rezerv edilmiş komissiyaların taleyi payout statusundan asılıdır */
      var L=this._ledger(); var ch=false;
      L.forEach(function(c){ if (c.payoutId!==id) return;
        if (status==='paid' && c.status==='reserved') { c.status='paid'; c.paidAt=iso(new Date()); ch=true; }
        else if ((status==='rejected'||status==='cancelled') && c.status==='reserved') { c.status='available'; c.payoutId=null; ch=true; } });
      if (ch) this._wrL(L); }
  };
})();

/* =========================================================================
   AbtrSafeSVG — sual şəkillərinin (SVG) təhlükəsiz yerləşdirilməsi
   -------------------------------------------------------------------------
   Sual bankındakı `q.svg` panellərdə birbaşa `el.innerHTML = q.svg` ilə
   qoyulurdu. SVG içində skript İŞLƏYİR, yəni sual yaza bilən hər kəs
   (müəllim və ya bankı redaktə edən) BAŞQASININ brauzerində kod icra
   edə bilirdi — o cümlədən imtahan verən tələbənin və sualı baxan
   ADMİNİN səhifəsində (sessiya oğurluğu, səlahiyyət yüksəlişi).

   Burada SVG DOM kimi parse olunur və təhlükəli hər şey atılır:
     • <script>, <foreignObject>, <iframe>, <object>, <embed>, <use>,
       <animate…> (hücum vektorudur), <set>, <handler>
     • bütün on* hadisə atributları
     • href/xlink:href-də javascript:/data: (yalnız #fragment qalır)
     • <style> içindəki @import / url(...)
   ========================================================================= */
window.AbtrSafeSVG = (function () {
  /* AĞ SİYAHI — sual şəkillərində həqiqətən işlənən SVG elementləri */
  var OK_TAGS = ['svg','g','defs','title','desc','symbol','marker','clippath','mask',
    'path','rect','circle','ellipse','line','polyline','polygon',
    'text','tspan','textpath','tref',
    'lineargradient','radialgradient','stop','pattern','filter',
    'fegaussianblur','feoffset','feblend','femerge','femergenode','fedropshadow',
    'switch','style'];

  /* AĞ SİYAHI — atributlar. Hadisə (on*) və keçid (href/src) yoxdur. */
  var OK_ATTRS = ['id','class','d','fill','fill-opacity','fill-rule','stroke',
    'stroke-width','stroke-linecap','stroke-linejoin','stroke-dasharray',
    'stroke-dashoffset','stroke-opacity','stroke-miterlimit',
    'x','y','x1','y1','x2','y2','cx','cy','r','rx','ry','width','height',
    'viewbox','preserveaspectratio','transform','points','opacity','visibility',
    'font-family','font-size','font-weight','font-style','text-anchor',
    'dominant-baseline','letter-spacing','dx','dy','rotate',
    'offset','stop-color','stop-opacity','gradientunits','gradienttransform',
    'patternunits','clip-path','clip-rule','mask','marker-end','marker-start',
    'stddeviation','result','in','in2','mode','flood-color','flood-opacity',
    'xmlns','version','style'];

  /* Ad fəzası prefiksini kəsirik: XML-də tagName «x:script» ola bilər və
     qara siyahıda tapılmırdı. */
  function localName(el) {
    var t = String(el.localName || el.tagName || '').toLowerCase();
    var i = t.indexOf(':');
    return i >= 0 ? t.slice(i + 1) : t;
  }

  function safeStyle(v) {
    var lc = String(v || '').toLowerCase();
    if (lc.indexOf('url(') >= 0 || lc.indexOf('@import') >= 0
      || lc.indexOf('expression') >= 0 || lc.indexOf('javascript:') >= 0) return '';
    return v;
  }

  function clean(node) {
    var kids = Array.prototype.slice.call(node.children || []);
    kids.forEach(function (el) {
      var tag = localName(el);
      if (OK_TAGS.indexOf(tag) < 0) { el.parentNode.removeChild(el); return; }
      if (tag === 'style') {
        el.textContent = safeStyle(String(el.textContent || ''));
      }
      Array.prototype.slice.call(el.attributes || []).forEach(function (at) {
        var n = String(at.name || '').toLowerCase();
        var i = n.indexOf(':');
        var base = i >= 0 ? n.slice(i + 1) : n;
        if (OK_ATTRS.indexOf(base) < 0) { el.removeAttribute(at.name); return; }
        if (base === 'style') {
          var sv = safeStyle(at.value);
          if (sv) el.setAttribute(at.name, sv); else el.removeAttribute(at.name);
        }
      });
      clean(el);
    });
  }

  function parse(svg) {
    var src = String(svg == null ? '' : svg);
    if (!src.trim()) return null;
    var doc;
    try { doc = new DOMParser().parseFromString(src, 'image/svg+xml'); }
    catch (e) { return null; }
    if (!doc || !doc.documentElement) return null;
    if (doc.getElementsByTagName('parsererror').length) return null;
    var root = doc.documentElement;
    if (localName(root) !== 'svg') return null;
    Array.prototype.slice.call(root.attributes || []).forEach(function (at) {
      var n = String(at.name || '').toLowerCase();
      var i = n.indexOf(':');
      var base = i >= 0 ? n.slice(i + 1) : n;
      if (OK_ATTRS.indexOf(base) < 0) root.removeAttribute(at.name);
    });
    clean(root);
    return root;
  }

  return {
    /* Təmizlənmiş SVG mətni (uğursuzluqda boş sətir) */
    sanitize: function (svg) {
      var root = parse(svg);
      if (!root) return '';
      try { return new XMLSerializer().serializeToString(root); }
      catch (e) { return ''; }
    },
    /* el.innerHTML = svg ƏVƏZİNƏ bunu çağırın.
       Sətir yox, DOM DÜYÜNÜ yerləşdirilir: sənəd `image/svg+xml` kimi
       parse olunub HTML kimi geri yazılanda mXSS pəncərəsi açılırdı. */
    set: function (el, svg) {
      if (!el) return;
      try {
        var root = parse(svg);
        while (el.firstChild) el.removeChild(el.firstChild);
        if (root) el.appendChild(document.importNode(root, true));
      } catch (e) { try { el.textContent = ''; } catch (e2) {} }
    }
  };
})();

/* =========================================================================
   AbtrInitials — addan inisiallar, adsız/pozuq qeyddə ÇÖKMÜR
   -------------------------------------------------------------------------
   Əvvəl panellərdə 22 yerdə `x.name.split(' ')` qorumasız idi; adı olmayan
   bir qeyd bütün paneli dayandırırdı. Bu funksiya həmişə sətir qaytarır.
   ========================================================================= */
window.AbtrInitials = function (name, fallback) {
  var s = String(name == null ? '' : name).trim();
  if (!s) return fallback === undefined ? '—' : fallback;
  var parts = s.split(/\s+/).filter(Boolean);
  var out = parts.slice(0, 2).map(function (w) { return w.charAt(0); }).join('');
  return out ? out.toUpperCase() : (fallback === undefined ? '—' : fallback);
};

/* =========================================================================
   AbtrEsc — HTML mətn qaçışı
   -------------------------------------------------------------------------
   Çap/PDF hesabatları HTML-i sətir birləşdirməsi ilə qurur. İstifadəçi
   məzmunu (ad, qrup, e-poçt, paket adı) ora qaçışsız düşürdü və
   window.open('', '_blank') açan səhifənin origin-ini miras aldığı üçün
   bu, tam eyni-origin XSS idi. Bu funksiya yalnız mətni təhlükəsizləşdirir
   — görünüşə təsir etmir.
   ========================================================================= */
window.AbtrEsc = function (v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
};

/* =========================================================================
   AbtrSafeImg — sual şəklinin ünvanı
   -------------------------------------------------------------------------
   AI-nın (və ya sual yazanın) verdiyi ünvan olduğu kimi <img src> olurdu.
   Kənar ünvan skript işlətmir, LAKİN həmin sualı açan HƏR tələbənin IP-si,
   brauzeri və imtahan vaxtı üçüncü tərəfə gedir. Yalnız daxili mənbələrə
   icazə verilir.
   ========================================================================= */
window.AbtrSafeImg = function (u) {
  var s = String(u == null ? '' : u).trim();
  if (!s) return '';
  if (s.indexOf('data:image/') === 0) return s;      /* daxili, yerləşdirilmiş */
  /* DİQQƏT: '//host/...' protokolsuz ünvandır və KƏNAR host-a gedir —
     sadəcə '/' ilə başlamasına baxmaq boşluq idi. */
  if (s.indexOf('//') === 0) return '';
  if (s.charAt(0) === '/') return s;                 /* öz origin-imiz */
  try {
    var u2 = new URL(s, location.origin);
    if (u2.origin === location.origin) return s;     /* öz saytımız */
    /* Supabase Storage — fayllarımız orada saxlanılır */
    if (/.supabase.co$/i.test(u2.hostname) && u2.protocol === 'https:') return s;
  } catch (e) { return ''; }
  return '';
};
