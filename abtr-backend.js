/* =========================================================================
   abtr-backend.js — AbtrDB üçün write-through cache adapteri
   -------------------------------------------------------------------------
   data-layer.js-DƏN ƏVVƏL yüklənir. UI-da SIFIR dəyişiklik tələb edir:

     • boot-da /api/state bir sinxron sorğu ilə çəkilir → yaddaş Map-ına
     • getItem()  Map-dan SİNXRON oxuyur (mövcud müqavilə qorunur)
     • setItem()  Map + localStorage mirror + debounce ilə serverə POST
     • SSE ilə serverdən dəyişiklik gələndə Map yenilənir + 'abtr:sync' hadisəsi
     • server əlçatan deyilsə (file:// və ya offline) → təmiz localStorage
       rejiminə keçir; tətbiq bugünkü kimi işləməyə davam edir

   window.AbtrBackend ilə vəziyyət oxunur: { mode, online, user }
   ========================================================================= */
(function () {
  'use strict';

  var CAN_HTTP = typeof location !== 'undefined' && /^https?:$/.test(location.protocol);
  var API = '/api';
  var FLUSH_MS = 400;
  var clientId = (function () {
    try {
      var k = 'abtr_clientId', v = localStorage.getItem(k);
      if (!v) { v = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); localStorage.setItem(k, v); }
      return v;
    } catch (e) { return 'c' + Math.random().toString(36).slice(2, 10); }
  })();

  /* ---------- lokal fallback ---------- */
  var Local = {
    getItem: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    setItem: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    removeItem: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  var state = {
    mode: 'local',      /* 'local' | 'remote' */
    online: false,
    user: null,
    serverTime: null
  };
  window.AbtrBackend = state;

  if (!CAN_HTTP) {
    /* file:// ilə açılıb — bugünkü davranış, heç nə dəyişmir */
    window.AbtrBackend.reason = 'file_protocol';
    return;
  }

  /* ---------- boot: sinxron hidrasiya ----------
     Panellər getItem()-i sinxron çağırır, ona görə ilk state
     render-dən ƏVVƏL yaddaşda olmalıdır. Bu, tək boot sorğusudur. */
  var cache = Object.create(null);
  var loaded = false;

  try {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', API + '/state', false);  /* sinxron — yalnız boot-da */
    xhr.withCredentials = true;
    xhr.send(null);
    if (xhr.status >= 200 && xhr.status < 300) {
      var res = JSON.parse(xhr.responseText);
      if (res && res.ok) {
        var st = res.state || {};
        for (var k in st) if (Object.prototype.hasOwnProperty.call(st, k)) cache[k] = st[k];
        state.user = res.user || null;
        state.serverTime = res.serverTime || null;
        state.mode = 'remote';
        state.online = true;
        loaded = true;
      }
    }
  } catch (e) {
    /* server işləmir — lokal rejim */
  }

  /* =======================================================================
     Giriş qoruyucusu
     -----------------------------------------------------------------------
     Panel faylları statik xidmət olunur, yəni URL-i bilən hər kəs onları
     aça bilir. Data serverdə qorunur (qonaq boş state alır), lakin panelin
     özünün açılması yanlış təəssürat yaradır.

     Ona görə: giriş etməyibsə və ya rolu uyğun deyilsə → Landing-ə.
     Yalnız server rejimində işləyir — offline/fayl rejimində toxunmur.
     ======================================================================= */
  (function accessGuard() {
    if (!loaded) return;                       /* server yoxdur — qoruma yox */
    var path = decodeURIComponent(location.pathname);
    if (/Landing/i.test(path)) return;         /* giriş səhifəsi açıqdır */

    var need = null;
    if (/Admin\.dc\.html$/i.test(path)) need = ['admin'];
    else if (/Teacher\.dc\.html$/i.test(path)) need = ['teacher', 'admin'];
    else if (/Student\.dc\.html$/i.test(path)) need = ['student', 'teacher', 'admin'];
    if (!need) return;                         /* tanınmayan səhifə — toxunma */

    var role = state.user && state.user.role;
    if (role && need.indexOf(role) >= 0) return;

    var why = role ? 'rol' : 'giris';
    location.replace('/Landing%20Page.dc.html?need=' + why);
  })();

  if (!loaded) {
    window.AbtrBackend.reason = 'server_unreachable';
    return;    /* AbtrDB təyin edilmir → data-layer.js LocalAdapter-i qurur */
  }

  window.__ABTR_REMOTE = true;

  /* ---------- yazı növbəsi ---------- */
  var pending = Object.create(null);
  var pendingCount = 0;
  var timer = null;

  /* keepalive bayrağının brauzerdə 64 KB sərt limiti var: yük böyükdürsə
     sorğu ümumiyyətlə göndərilmir və xəta səssizcə udulur. Admin paneli
     bütün məzmunu (sual bankı, paketlər, materiallar) tək açarda saxlayır
     və bu asanlıqla 64 KB-ı keçir — nəticədə yazı serverə heç vaxt çatmırdı.
     Ona görə keepalive YALNIZ səhifə bağlananda və yalnız kiçik yükdə.
     Uğursuz göndəriş isə itmir — növbəyə qaytarılır və yenidən cəhd olunur. */
  var KEEPALIVE_MAX = 60000;
  var retryTimer = null;

  var failStreak = 0;
  /* Yazı problemi SƏSSİZ qalmamalıdır — istifadəçi işini itirməzdən əvvəl bilsin. */
  function warn(msg) {
    try {
      if (window.AbtrToast) window.AbtrToast(msg, false);
      else console.warn('[abtr]', msg);
    } catch (e) { /* toast yoxdursa səssiz */ }
  }

  function requeue(patch) {
    var keys = Object.keys(patch);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k in pending) continue;      /* daha yeni dəyər var — toxunma */
      pending[k] = patch[k];
      pendingCount++;
    }
    if (!retryTimer) {
      retryTimer = setTimeout(function () { retryTimer = null; flush(); }, 4000);
    }
  }

  function flush(onUnload) {
    timer = null;
    if (!pendingCount) return Promise.resolve();
    var patch = pending;
    pending = Object.create(null);
    pendingCount = 0;
    try {
      var body = JSON.stringify({ patch: patch, clientId: clientId });
      var opts = {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: body
      };
      if (onUnload && body.length < KEEPALIVE_MAX) opts.keepalive = true;

      return fetch(API + '/state', opts)
        .then(function (r) {
          /* fetch 4xx/5xx-də RƏDD ETMİR. Status yoxlanmadığı üçün 413/500/503
             cavabı «uğur» sayılır və patch atılırdı: istifadəçi bir şey yaradır,
             səhifəni yeniləyəndə isə hər şey köhnə vəziyyətə qayıdır — heç bir
             xəta görünmədən. İndi status yoxlanılır və yazı növbəyə qaytarılır. */
          if (!r.ok) {
            var err = new Error('http_' + r.status);
            err.status = r.status;
            throw err;
          }
          return r.json();
        }).then(function (r) {
          if (!r || r.ok === false) throw new Error((r && r.err) || 'write_failed');
          state.online = true;
          failStreak = 0;
          if (r.rejected && r.rejected.length) {
            /* Server rədd edən açarları geri oxuyuruq — client saxta dəyər
               saxlamasın. */
            r.rejected.forEach(function (x) { refreshKeys([x.key]); });
            /* «forbidden» / «server_only» NORMALDIR: həmin açar serverə
               aiddir və client onu dəyişə bilməz — istifadəçiyə qırmızı
               xəbərdarlıq göstərmək yanlış təəssürat yaradır. Yalnız
               məzmun formasının səhv olduğu hal (bad_shape) bildirilir;
               qalanı konsola yazılır. */
            var loud = r.rejected.filter(function (x) { return x.why === 'bad_shape'; });
            if (loud.length) {
              warn('Bəzi dəyişikliklər saxlanmadı: '
                + loud.map(function (x) { return x.key; }).join(', '));
            }
            try {
              console.warn('[abtr] rədd edilən açarlar:',
                r.rejected.map(function (x) { return x.key + ' (' + x.why + ')'; }).join(', '));
            } catch (e) {}
          }
        })['catch'](function (e) {
          state.online = false;
          state.lastWriteError = (e && e.message) || 'network';
          failStreak++;
          if (failStreak === 3) {
            warn('Dəyişikliklər serverə yazılmır (' + state.lastWriteError
              + '). Səhifəni yeniləməyin — yenidən cəhd edilir.');
          }
          requeue(patch);
        });
    } catch (e) { state.online = false; requeue(patch); return Promise.resolve(); }
  }

  /* Növbəni dərhal boşalt və nəticəni gözlə (naviqasiyadan əvvəl lazımdır) */
  state.flush = function () {
    if (timer) { clearTimeout(timer); timer = null; }
    return Promise.resolve(flush());
  };

  function queue(key, value) {
    if (!(key in pending)) pendingCount++;
    pending[key] = value;
    if (!timer) timer = setTimeout(flush, FLUSH_MS);
  }

  /* səhifə bağlananda növbəni boşalt */
  window.addEventListener('pagehide', function () { if (pendingCount) flush(true); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden' && pendingCount) flush(true);
  });

  /* ---------- adapter ---------- */
  var Remote = {
    getItem: function (k) {
      var v = cache[k];
      return (v === undefined) ? null : v;
    },
    setItem: function (k, v) {
      var s = String(v);
      if (cache[k] === s) return;
      cache[k] = s;
      Local.setItem(k, s);          /* offline mirror */
      queue(k, s);
    },
    removeItem: function (k) {
      if (!(k in cache)) return;
      delete cache[k];
      Local.removeItem(k);
      queue(k, null);
    }
  };

  window.AbtrDB = Remote;

  /* Yalnız lokal cache-ə yaz, serverə GÖNDƏRMƏ.
     Şəkil yükləməsi üçün: böyük base64 blob serverə getməsin,
     əvəzinə təmizlənmiş (URL-li) variant göndərilsin. */
  state.setLocal = function (k, v) {
    var s = String(v);
    cache[k] = s;
    Local.setItem(k, s);
  };
  /* Diaqnostika: hansı açar nə qədər yer tutur və növbədə nə qalıb.
     Yazı problemi olanda konsolda AbtrBackend.diag() ilə baxmaq üçün. */
  state.diag = function () {
    var rows = [];
    for (var k in cache) if (Object.prototype.hasOwnProperty.call(cache, k)) {
      rows.push({ key: k, kb: Math.round(String(cache[k]).length / 1024 * 10) / 10 });
    }
    rows.sort(function (a, b) { return b.kb - a.kb; });
    return {
      mode: state.mode, online: state.online,
      lastWriteError: state.lastWriteError || null,
      pending: Object.keys(pending),
      totalKb: Math.round(rows.reduce(function (a, r) { return a + r.kb; }, 0) * 10) / 10,
      keys: rows.slice(0, 12)
    };
  };

  state.getLocal = function (k) { var v = cache[k]; return v === undefined ? null : v; };

  /* Keşdəki BÜTÜN açarların adları. diag() bunun üçün yaramır: o,
     diaqnostika məqsədlidir və siyahını ən böyük 12 açarla kəsir.
     Admin panelinin «Data ixrac et» düyməsi buna görə localStorage-dan
     yığırdı və server rejimində demək olar boş fayl verirdi — çünki
     localStorage yalnız BU BRAUZERİN yazdığı açarları saxlayır. */
  state.keys = function () {
    var out = [];
    for (var k in cache) if (Object.prototype.hasOwnProperty.call(cache, k)) out.push(k);
    return out;
  };

  /* ---------- serverdən yeniləmə ---------- */
  function refreshKeys(list) {
    return fetch(API + '/state', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res || !res.ok) return;
        var st = res.state || {};
        var changed = [];
        var want = list && list.length ? list : Object.keys(st);
        want.forEach(function (k) {
          var nv = Object.prototype.hasOwnProperty.call(st, k) ? st[k] : undefined;
          if (cache[k] !== nv) {
            if (nv === undefined) delete cache[k]; else cache[k] = nv;
            changed.push(k);
          }
        });
        state.user = res.user || null;
        if (changed.length) {
          try { window.dispatchEvent(new CustomEvent('abtr:sync', { detail: { keys: changed } })); } catch (e) {}
        }
        return changed;
      })['catch'](function () {});
  }
  state.refresh = refreshKeys;

  /* ---------- Dövri yeniləmə (SSE mövcud deyilsə) ----------
     Serverless hostinqdə (Vercel) uzunömürlü SSE bağlantısı saxlamaq olmur —
     server 204 qaytarır və biz sakit dövri yeniləməyə keçirik. */
  var pollTimer = null;
  function startPolling() {
    if (pollTimer) return;
    state.transport = 'polling';
    pollTimer = setInterval(function () {
      if (document.visibilityState === 'hidden') return;   /* fonda sorğu göndərmə */
      refreshKeys([]);
    }, 15000);
    /* Səhifəyə qayıdanda dərhal yenilə */
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') refreshKeys([]);
    });
  }

  /* ---------- SSE: canlı sinxronizasiya (polling-i əvəz edir) ---------- */
  (function connectSSE() {
    if (typeof EventSource === 'undefined') return startPolling();

    /* Server SSE-ni dəstəkləyirmi? (204 → serverless) */
    fetch(API + '/events?probe=1', { credentials: 'same-origin' })
      .then(function (r) {
        if (r.status === 204) { startPolling(); return; }
        openStream();
      })['catch'](function () { startPolling(); });

    function openStream() {
    var es;
    try { es = new EventSource(API + '/events?clientId=' + encodeURIComponent(clientId)); }
    catch (e) { return startPolling(); }
    state.transport = 'sse';

    es.addEventListener('state', function (ev) {
      var d = {};
      try { d = JSON.parse(ev.data || '{}'); } catch (e) {}
      if (d.by && d.by === (state.user && state.user.id) && d.keys) {
        /* öz yazımız geri gəldi — yenə də oxu, server normalize etmiş ola bilər */
      }
      refreshKeys(d.keys || []);
    });
    es.addEventListener('users', function () { refreshKeys(['abtr_users']); });
    es.onopen = function () { state.online = true; };
    es.onerror = function () { state.online = false; /* EventSource özü yenidən qoşulur */ };
    state.es = es;
    }
  })();

  /* ---------- auth köməkçiləri (UI-dan istifadə üçün) ---------- */
  function post(url, body) {
    return fetch(API + url, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (r) { return r.json(); });
  }
  state.post = post;
  state.login = function (email, password) {
    return post('/auth/login', { email: email, password: password }).then(function (r) {
      if (r.ok) { state.user = r.user; return refreshKeys([]).then(function () { return r; }); }
      return r;
    });
  };
  state.register = function (data) {
    return post('/auth/register', data).then(function (r) {
      if (r.ok) { state.user = r.user; return refreshKeys([]).then(function () { return r; }); }
      return r;
    });
  };
  state.logout = function () {
    return post('/auth/logout', {}).then(function (r) { state.user = null; return r; });
  };
})();
