/* =========================================================================
   abtr-sync.js — biznes əməliyyatlarını serverə yönləndirir
   -------------------------------------------------------------------------
   data-layer.js-DƏN SONRA yüklənir. Panellərin çağırdığı funksiyaların
   İMZASI VƏ SİNXRON QAYTARMA DAVRANIŞI eyni qalır — UI dəyişmir.

   Model: optimistik lokal yazı (dərhal, bugünkü kimi) + serverə sorğu.
   Server avtoritetdir: qiyməti plandan götürür, komissiyanı yenidən hesablayır,
   nəticəni geri göndərir → cache yenilənir → 'abtr:sync' hadisəsi.

   Beləliklə:
     • istifadəçi qiyməti saxtalaşdıra bilmir (AUDIT-003)
     • entitlement serverdə yoxlanılır (AUDIT-008)
     • imtahan balı serverdə hesablanır (AUDIT-004)
   Server yoxdursa — heç nə sarılmır, tətbiq bugünkü kimi işləyir.
   ========================================================================= */
(function () {
  'use strict';

  /* Versiya damğası — brauzerin köhnə (keşlənmiş) fayl işlətdiyini
     yoxlamaq üçün. Konsolda:  ABTR_BUILD
     Hər deploy-da bu sətir yenilənir. */
  window.ABTR_BUILD = '2026-09-02-b';

  var B = window.AbtrBackend;
  if (!B || B.mode !== 'remote' || !B.post) return;   /* lokal rejim — toxunma */

  var post = B.post;
  var refresh = B.refresh || function () { return Promise.resolve(); };

  function idem(kind) {
    return kind + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  /* Server cavabı gələndə cache-i yenilə və UI-a xəbər ver.
     Panellər 'abtr:sync'-ə qulaq asmasa belə, növbəti render cache-dən oxuyur. */
  function reconcile(keys) {
    return refresh(keys || []);
  }

  /* ---------------- ödəniş provayderi ---------------- */
  var PAY = { provider: 'none', enabled: false };
  fetch('/api/pay/config', { credentials: 'same-origin' })
    .then(function (r) { return r.json(); })
    .then(function (r) { if (r && r.ok) { PAY.provider = r.provider; PAY.enabled = r.enabled; } })
    ['catch'](function () {});
  window.AbtrPay = PAY;

  /* Ödəniş səhifəsinə yönləndir (provayder tələb edirsə) */
  function runPayment(kind, args) {
    return post('/pay/start', Object.assign({ kind: kind, returnUrl: location.href }, args))
      .then(function (r) {
        if (!r || !r.ok) return r;
        /* Provayder ödəniş səhifəsi verdi → istifadəçini ora göndər */
        if (r.payUrl) { location.href = r.payUrl; return r; }
        /* manual rejim — server artıq təsdiqləyib */
        reconcile(['abtr_subs', 'abtr_payTx', 'abtr_commTx']);
        return r;
      });
  }
  PAY.start = runPayment;

  /* Qısa bildiriş — panelin dizayn dilində (Poppins, eyni radius/kölgə).
     Ödəniş rədd olunanda istifadəçi indiyə qədər HEÇ NƏ görmürdü: abunəlik
     bir anlıq görünüb sonra səssizcə itirdi. Səbəbi göstəririk. */
  function toast(msg, good) {
    try {
      var el = document.getElementById('abtr-toast');
      if (!el) {
        el = document.createElement('div');
        el.id = 'abtr-toast';
        el.style.cssText = 'position:fixed; left:50%; bottom:26px; transform:translateX(-50%);'
          + ' z-index:99999; max-width:min(92vw,470px); padding:13px 18px; border-radius:12px;'
          + " font-family:Poppins,system-ui,sans-serif; font-size:13.5px; font-weight:600;"
          + ' line-height:1.5; text-align:center; color:#fff; transition:opacity .35s;'
          + ' box-shadow:0 16px 40px rgba(0,0,0,.35); backdrop-filter:blur(10px);';
        document.body.appendChild(el);
      }
      el.style.background = good ? 'rgba(22,163,74,.94)' : 'rgba(220,38,38,.94)';
      el.textContent = msg;
      el.style.opacity = '1';
      if (el.__t) clearTimeout(el.__t);
      el.__t = setTimeout(function () { el.style.opacity = '0'; }, 7000);
    } catch (e) {}
  }

  /* Panellər də bildiriş göstərə bilsin (AI xətaları üçün). */
  window.AbtrToast = toast;

  var PAY_ERRS = {
    payments_disabled: 'Ödəniş sistemi hələ qoşulmayıb. Abunəliyi administrator aktivləşdirir — onunla əlaqə saxlayın.',
    plan_inactive: 'Bu plan hazırda əlçatan deyil.',
    unauthorized: 'Əvvəlcə hesabınıza daxil olun.'
  };
  function payFail(r) {
    toast(PAY_ERRS[r && r.err] || 'Əməliyyat tamamlanmadı. Administratora müraciət edin.', false);
  }

  /* ---------------- AbtrSub ---------------- */
  var S = window.AbtrSub;
  if (S) {
    var _subscribe = S.subscribe.bind(S);
    S.subscribe = function (email, planCode, meta) {
      /* Ödəniş provayderi aktivdirsə: abunəliyi AÇMIRIQ — əvvəl ödəniş.
         Abunəlik yalnız provayder təsdiqindən sonra serverdə açılır. */
      if (PAY.enabled && PAY.provider !== 'manual') {
        runPayment('subscription', { planCode: planCode })['catch'](function () {});
        /* UI-a «gözlə» cavabı — mövcud kod ok:false-u səssizcə keçir */
        return { ok: false, pending: true, err: 'payment_redirect' };
      }
      var local = _subscribe(email, planCode, meta);      /* dərhal — UI gözləmir */
      post('/pay/start', { kind: 'subscription', planCode: planCode })
        .then(function (r) {
          if (r && r.ok) { reconcile(['abtr_subs', 'abtr_payTx', 'abtr_commTx']); return; }
          /* server rədd etdi → həqiqəti geri qaytar VƏ səbəbi de */
          reconcile(['abtr_subs', 'abtr_payTx']);
          payFail(r);
        })['catch'](function () { reconcile(['abtr_subs']); payFail(null); });
      return local;
    };

    var _cancel = S.cancel.bind(S);
    S.cancel = function (email) {
      var local = _cancel(email);
      post('/sub/cancel', {}).then(function () { reconcile(['abtr_subs']); })['catch'](function () {});
      return local;
    };

    var _resume = S.resume.bind(S);
    S.resume = function (email) {
      var local = _resume(email);
      post('/sub/resume', {}).then(function () { reconcile(['abtr_subs']); })['catch'](function () {});
      return local;
    };

    if (S.scheduleDowngrade) {
      var _down = S.scheduleDowngrade.bind(S);
      S.scheduleDowngrade = function (email, planCode) {
        var local = _down(email, planCode);
        post('/sub/downgrade', { planCode: planCode }).then(function () { reconcile(['abtr_subs']); })['catch'](function () {});
        return local;
      };
    }

    var _refund = S.refund.bind(S);
    S.refund = function (paymentId, reason, adminId, partialAmount) {
      var local = _refund(paymentId, reason, adminId, partialAmount);
      post('/sub/refund', { paymentId: paymentId, reason: reason, partialAmount: partialAmount })
        .then(function () { reconcile(['abtr_payTx', 'abtr_commTx', 'abtr_subs']); })['catch'](function () {});
      return local;
    };

    /* birdəfəlik paket alışı — qiyməti server təsdiqləyir */
    var _pay = S.pay.bind(S);
    S.pay = function (email, tx) {
      if (tx && tx.type === 'exam' && tx.pkgId != null && Number(tx.amount) > 0) {
        if (PAY.enabled && PAY.provider !== 'manual') {
          /* Real provayder: paket ödəniş təsdiqindən sonra açılır */
          runPayment('exam', { pkgId: tx.pkgId })['catch'](function () {});
          return { ok: false, pending: true, err: 'payment_redirect' };
        }
        var local0 = _pay(email, tx);
        post('/pay/start', { kind: 'exam', pkgId: tx.pkgId })
          .then(function (r) {
            reconcile(['abtr_payTx', 'abtr_commTx']);
            if (!(r && r.ok)) payFail(r);
          })['catch'](function () { payFail(null); });
        return local0;
      }
      return _pay(email, tx);
    };
  }

  /* ---------------- AbtrMod (moderasiya) ----------------
     Müəllim tələbəni bloklaya bilir, amma abtr_moderation ADMIN_WRITE-dır:
     birbaşa yazı server tərəfindən səssizcə rədd olunurdu — blok panelə
     görünür, sonrakı reconcile-də isə itir, tələbə girməyə davam edirdi.
     Blok/açma serverdəki sahiblik-yoxlamalı marşruta yönləndirilir (müəllim
     yalnız öz tələbəsi; admin istənilən). Nəticə reconcile ilə geri oxunur;
     server rədd edərsə optimistik dəyər avtomatik geri alınır. */
  var MOD = window.AbtrMod;
  if (MOD) {
    var _modToast = function (r) {
      if (r && r.ok) return;
      var msg = { not_your_student: 'Bu tələbə sizə bağlı deyil.',
        admin_block: 'Admin bloku müəllim tərəfindən açıla bilməz.',
        not_student: 'Belə tələbə yoxdur.', forbidden: 'İcazə yoxdur.',
        db_write_failed: 'Baza yazısı alınmadı.' }[(r && r.err)] ;
      if (msg && window.AbtrToast) window.AbtrToast(msg, false);
    };
    var _mblock = MOD.blockStudent.bind(MOD);
    var _munblock = MOD.unblockStudent.bind(MOD);
    MOD.blockStudent = function (email, by, reason) {
      var local = _mblock(email, by, reason);
      post('/teacher/block-student', { email: email, block: true, reason: reason || '' })
        .then(function (r) { reconcile(['abtr_moderation']); _modToast(r); })
        ['catch'](function () { reconcile(['abtr_moderation']); });
      return local;
    };
    MOD.unblockStudent = function (email) {
      var local = _munblock(email);
      post('/teacher/block-student', { email: email, block: false })
        .then(function (r) { reconcile(['abtr_moderation']); _modToast(r); })
        ['catch'](function () { reconcile(['abtr_moderation']); });
      return local;
    };
  }

  /* ---------------- AbtrEarn ---------------- */
  var E = window.AbtrEarn;
  if (E) {
    var _req = E.requestPayout.bind(E);
    E.requestPayout = function (teacherEmail, amount) {
      var local = _req(teacherEmail, amount);
      if (local && local.ok) {
        post('/earn/payout', { amount: amount })
          .then(function () { reconcile(['abtr_commTx', 'abtr_payouts']); })['catch'](function () {});
      }
      return local;
    };

    var _set = E.setPayout.bind(E);
    E.setPayout = function (id, status, adminId) {
      var local = _set(id, status, adminId);
      post('/earn/payout/set', { id: id, status: status })
        .then(function () { reconcile(['abtr_commTx', 'abtr_payouts']); })['catch'](function () {});
      return local;
    };
  }

  /* ---------------- imtahan: server tərəfi qiymətləndirmə ----------------
     Panel nəticəni lokal hesablayıb abtr_results-a yazır. Server 'abtr_results'
     açarına client yazısını qəbul etmir (server_only), ona görə nəticəni
     buradan submit edirik — server yenidən hesablayır və özü yazır. */
  window.AbtrExam = {
    /* AbtrExam.fetch SİLİNDİ (AUDIT) — heç bir panel işlətmirdi və
       arxadakı /api/exam/questions limitsiz sessiya sətri yaradırdı.
       Suallar /api/state ilə (cavabsız) gəlir, açar isə examkey axını ilə. */
    /* Cavabları serverdə qiymətləndir */
    submit: function (payload) {
      return post('/exam/submit', payload).then(function (r) {
        if (r && r.ok) reconcile(['abtr_results']);
        return r;
      });
    }
  };

  /* Panel nəticəni abtr_results-a yazanda tutub serverə göndəririk.
     Panel `all.push(rec)` edir — yeni yazı massivin SONUNDADIR.
     UI dəyişmir: lokal cache dərhal yenilənir, nəticə ekranı gecikmir.
     Server balı verifyRecord() ilə yenidən hesablayır və özü saxlayır. */
  (function hookResults() {
    var DB = window.AbtrDB;
    if (!DB) return;
    var sent = Object.create(null);

    var _setItem = DB.setItem.bind(DB);
    DB.setItem = function (k, v) {
      _setItem(k, v);                       /* cache + offline mirror, əvvəlki kimi */
      if (k !== 'abtr_results') return;
      try {
        var arr = JSON.parse(v);
        if (!Array.isArray(arr) || !arr.length) return;
        var rec = arr[arr.length - 1];      /* ən yeni yazı sondadır */
        if (!rec || !rec.date) return;
        var sig = String(rec.user || '') + '|' + rec.date;
        if (sent[sig]) return;
        sent[sig] = true;
        /* Nəticəni REAL imtahan sessiyasına bağlayırıq: server sahibi,
           vaxtı, təkrar istifadəni və sual sayını yoxlayır və qeydi
           `verified` işarəsi ilə saxlayır. Sessiya yoxdursa qeyd yenə
           qəbul olunur — dürüst nəticə İTMİR. */
        var _sid = null;
        try { _sid = window.AbtrExamKey && window.AbtrExamKey.lastSid; } catch (e) {}
        var _out = rec;
        if (_sid) { _out = {}; for (var _k in rec) { if (Object.prototype.hasOwnProperty.call(rec, _k)) _out[_k] = rec[_k]; } _out.examSid = _sid; }
        window.AbtrExam.submit({ record: _out })['catch'](function () { delete sent[sig]; });
        try { if (window.AbtrExamKey) window.AbtrExamKey.lastSid = null; } catch (e) {}
      } catch (e) {}
    };
  })();

  /* =======================================================================
     Landing: real autentifikasiya (AUDIT-001)
     -----------------------------------------------------------------------
     Mövcud «Daxil ol / Qeydiyyat» düyməsi <a href="Student.dc.html…">-dir.
     Markup-a TOXUNMURUQ — klik hadisəsini bubble fazasında tuturuq:
       1) DC-nin öz onClick-i (saveReg) əvvəl işləyir və abt-reg yazır
       2) biz email + şifrəni DOM-dan oxuyub serverə göndəririk
       3) uğurlu olsa href-ə keçirik, olmasa mövcud sahənin altında xəbər veririk
     ======================================================================= */
  (function landingAuth() {
    function findAuthAnchor(el) {
      while (el && el !== document) {
        if (el.tagName === 'A') {
          var h = el.getAttribute('href') || '';
          if (/^(Student|Teacher)\.dc\.html/.test(h)) return el;
          return null;
        }
        el = el.parentNode;
      }
      return null;
    }

    /* Düymənin mətnindən rejimi anlayırıq — DC state-inə toxunmadan. */
    function isRegisterTab(a) {
      var t = (a.textContent || '').toLowerCase();
      return t.indexOf('qeydiyyat') >= 0 || t.indexOf('регист') >= 0;
    }

    function fieldsFor(a) {
      var box = a.parentElement;
      for (var i = 0; i < 4 && box; i++) {
        var em = box.querySelector('input[type="email"]');
        /* Şifrə xanası «göstər» rejimində type="text" olur. Əvvəl yalnız
           type="password" axtarılırdı: şifrə göstəriləndə sahə tapılmır,
           klik tutulmur və <a> heç bir yoxlama olmadan panelə keçirdi. */
        var pw = box.querySelector('input[data-abtr-pass]')
          || box.querySelector('input[type="password"]');
        if (em && pw) return { email: em, pass: pw, box: box };
        box = box.parentElement;
      }
      return null;
    }

    var busy = false;

    function notify(a, msg, good) {
      var id = 'abtr-auth-msg';
      var el = document.getElementById(id);
      if (!el) {
        el = document.createElement('div');
        el.id = id;
        /* mövcud dizayn dili: eyni radius, eyni font, forma daxilində */
        el.style.cssText = 'margin-top:10px; padding:10px 13px; border-radius:10px; font-family:inherit;'
          + ' font-size:13px; font-weight:600; text-align:center; line-height:1.4;';
        a.parentElement.insertBefore(el, a.nextSibling);
      }
      /* good === null → «gözlənilir»: neytral rəng + fırlanan göstərici */
      var pending = (good === null);
      el.style.background = pending ? 'rgba(148,163,184,.16)'
        : (good ? 'rgba(34,197,94,.14)' : 'rgba(239,68,68,.14)');
      el.style.color = pending ? 'var(--lp-muted, #94a3b8)' : (good ? '#22c55e' : '#f87171');
      if (pending) {
        el.innerHTML = '<span class="abtr-spin"></span>';
        el.appendChild(document.createTextNode(msg));
      } else {
        el.textContent = msg;
      }
    }

    /* «Daxil ol» klikdən sonra heç bir əlamət vermirdi: <a> preventDefault
       edilir, sorğu isə bir neçə saniyə çəkə bilir — istifadəçi düymənin
       basıldığını bilmirdi.
       Düymənin DOM-una toxunmuruq: DC komponenti hər setState-də yenidən
       render edir və istənilən dəyişikliyi silir. Ona görə vəziyyət <body>
       atributundadır (React ona baxmır) + mövcud mesaj qutusunda mətn. */
    function ensureBusyCss() {
      if (document.getElementById('abtr-busy-css')) return;
      var st = document.createElement('style');
      st.id = 'abtr-busy-css';
      st.textContent = '@keyframes abtrSpin{to{transform:rotate(360deg)}}'
        + 'body[data-abtr-auth="1"] a[href^="Student.dc.html"],'
        + 'body[data-abtr-auth="1"] a[href^="Teacher.dc.html"]'
        + '{opacity:.6!important;pointer-events:none!important;cursor:progress!important;}'
        + '.abtr-spin{width:14px;height:14px;border-radius:50%;display:inline-block;'
        + 'vertical-align:-2px;margin-right:8px;border:2px solid currentColor;'
        + 'border-top-color:transparent;animation:abtrSpin .7s linear infinite;}';
      document.head.appendChild(st);
    }
    function setBusy(a, on, label) {
      ensureBusyCss();
      if (on) {
        document.body.setAttribute('data-abtr-auth', '1');
        notify(a, label || 'Yoxlanılır…', null);
      } else {
        document.body.removeAttribute('data-abtr-auth');
      }
    }

    var ERRS = {
      email_not_verified: 'Hesabınız hələ təsdiqlənməyib. Poçtunuzu yoxlayın və ya administrator təsdiqini gözləyin.',
      no_such_user: 'Bu e-poçt ilə istifadəçi tapılmadı.',
      bad_password: 'Şifrə yanlışdır.',
      blocked: 'Hesab bloklanıb.',
      email_taken: 'Bu e-poçt artıq qeydiyyatdadır — «Daxil ol» bölməsinə keçin.',
      weak_password: 'Şifrə ən azı 6 simvol olmalıdır.',
      invalid_email: 'E-poçt ünvanı düzgün deyil.'
    };

    /* Mesajın altında ikinci dərəcəli düymə — eyni dizayn dilində */
    function secondaryButton(a, id, label, onClick) {
      var old = document.getElementById(id);
      if (old) old.remove();
      var b = document.createElement('button');
      b.id = id;
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = 'display:block; width:100%; margin-top:8px; padding:11px 14px; border-radius:10px;'
        + ' border:1px solid var(--lp-b2, rgba(255,255,255,.17)); background:transparent;'
        + ' color:#22d3ee; font-family:inherit; font-size:13px; font-weight:700; cursor:pointer;';
      b.onclick = function () { onClick(b); };
      var msg = document.getElementById('abtr-auth-msg');
      (msg || a).parentElement.insertBefore(b, (msg || a).nextSibling);
      return b;
    }

    /* «Təsdiq məktubunu yenidən göndər» */
    function offerResend(a, email) {
      secondaryButton(a, 'abtr-resend', 'Təsdiq məktubunu yenidən göndər', function (b) {
        b.disabled = true;
        b.textContent = 'Göndərilir…';
        post('/auth/resend', { email: email })
          .then(function () { b.textContent = 'Göndərildi — poçtunuzu yoxlayın'; })
          ['catch'](function () { b.disabled = false; b.textContent = 'Alınmadı, yenidən cəhd edin'; });
      });
    }

    /* «Şifrəni unutmusunuz?» — bərpa linki e-poçta gedir */
    function offerForgot(a, email) {
      secondaryButton(a, 'abtr-forgot', 'Şifrəni unutmusunuz? Bərpa linki göndər', function (b) {
        b.disabled = true;
        b.textContent = 'Göndərilir…';
        post('/auth/forgot', { email: email })
          .then(function () {
            b.textContent = 'Göndərildi — poçtunuzu yoxlayın';
          })['catch'](function () {
            b.disabled = false; b.textContent = 'Alınmadı, yenidən cəhd edin';
          });
      });
    }

    /* Qeydiyyatdan sonra istifadəçini «Daxil ol» tabına keçir və e-poçtu
       əvvəlcədən doldur — hesab təsdiqlənəndən sonra dərhal girə bilsin. */
    function switchToLogin(prefillEmail) {
      try {
        var labels = ['Daxil ol', 'Вход', 'Login', 'Giriş'];
        var btns = [].slice.call(document.querySelectorAll('button'));
        var hit = null;
        for (var i = 0; i < btns.length; i++) {
          if (labels.indexOf((btns[i].textContent || '').trim()) >= 0) { hit = btns[i]; break; }
        }
        if (!hit) return false;
        hit.click();
        if (prefillEmail) {
          setTimeout(function () {
            try {
              var ein = document.querySelector('input[type="email"]');
              if (ein) { ein.value = prefillEmail; ein.dispatchEvent(new Event('input', { bubbles: true })); }
            } catch (e) {}
          }, 300);
        }
        return true;
      } catch (e) { return false; }
    }

    document.addEventListener('click', function (ev) {
      var a = findAuthAnchor(ev.target);
      if (!a) return;
      var f = fieldsFor(a);
      if (!f) return;                        /* gözlənilməz struktur — orijinal davranış */

      ev.preventDefault();
      if (busy) return;
      busy = true;
      setBusy(a, true, isRegisterTab(a) ? 'Qeydiyyat gedir…' : 'Yoxlanılır…');

      var href = a.getAttribute('href');
      var email = (f.email.value || '').trim();
      var pass = f.pass.value || '';

      /* saveReg() bu klikdə artıq işləyib — qeydiyyat rejimindəsə abt-reg təzədir */
      var reg = null;
      try { reg = JSON.parse(window.AbtrDB.getItem('abt-reg') || 'null'); } catch (e) {}
      var isRegister = !!(reg && reg.date && (Date.now() - new Date(reg.date).getTime()) < 4000);

      var done = function (r) {
        busy = false;
        /* Uğurda düymə «Panel açılır…» qalır — naviqasiya baş verir. */
        if (r && r.ok && !r.needsVerification) setBusy(a, true, 'Panel açılır…');
        else setBusy(a, false);

        /* Qeydiyyat: hesab yaranıb, amma təsdiq gözlənilir — panelə keçmirik */
        if (r && r.ok && r.needsVerification) {
          if (r.mailed) {
            notify(a, 'Təsdiq məktubu göndərildi: ' + email + '. Poçtunuzu yoxlayın (spam qovluğuna da baxın).', true);
          } else {
            notify(a, 'Hesabınız yaradıldı. Administrator təsdiqlədikdən sonra daxil ola biləcəksiniz.', false);
          }
          /* Mesaj oxunandan sonra «Daxil ol» tabına keç (e-poçt öncədən dolu). */
          setTimeout(function () { switchToLogin(email); }, 1800);
          return;
        }

        /* Giriş: e-poçt təsdiqlənməyib — yenidən göndərmə təklif et */
        if (r && !r.ok && r.err === 'email_not_verified') {
          notify(a, ERRS.email_not_verified, false);
          offerResend(a, email);
          return;
        }

        /* Parol səhvdirsə bərpa təklif et */
        if (r && !r.ok && r.err === 'bad_password') {
          notify(a, ERRS.bad_password, false);
          offerForgot(a, email);
          return;
        }

        if (r && r.ok) {
          /* panellər cari istifadəçini abt-reg-dən oxuyur */
          try {
            window.AbtrDB.setItem('abt-reg', JSON.stringify({
              role: r.user.role, name: r.user.name, email: r.user.email,
              firstName: r.user.firstName, lastName: r.user.lastName,
              phone: r.user.phone, group: r.user.group, gender: r.user.gender,
              subject: r.user.subject, school: r.user.school, grade: r.user.grade,
              teacherCode: r.user.teacherCode, date: new Date().toISOString()
            }));
          } catch (e) {}
          notify(a, 'Uğurlu — panel açılır…', true);
          /* Panel rola görə seçilir: admin Admin panelinə, müəllim Müəllim
             panelinə düşür. Əvvəl həmişə düymənin href-i işlədilirdi və
             admin tələbə panelində açılırdı. */
          var byRole = {
            admin: 'Admin.dc.html',
            teacher: 'Teacher.dc.html',
            student: 'Student.dc.html?role=student'
          };
          var dest = byRole[r.user.role] || href;
          /* abt-reg serverə çatmadan naviqasiya etmə */
          var go = function () { location.href = dest; };
          (B.flush ? B.flush() : Promise.resolve()).then(go, go);
        } else {
          notify(a, (r && ERRS[r.err]) || 'Əməliyyat alınmadı, yenidən cəhd edin.', false);
        }
      };

      if (isRegister) {
        var regPayload = {
          email: email, password: pass, role: reg.role,
          name: reg.name, phone: reg.phone, group: reg.group, gender: reg.gender,
          subject: reg.subject, school: reg.school, grade: reg.grade,
          teacherCode: reg.teacherCode || ''
        };
        /* Vercel serverless «cold-start»-da ilk yazı bəzən keçici db_write_failed
           qaytarır və istifadəçi 2 saniyəlik «alınmadı» görürdü. Bir dəfə səssiz
           təkrar edirik (funksiya artıq isti olur). db_write_failed = yazı
           təsdiqlənmədi (hesab yaranmayıb), ona görə təkrar təhlükəsizdir; nadir
           halda ilk cəhd əslində yaranıbsa təkrar email_taken verər — onu uğur
           kimi qəbul edirik (hesab mövcuddur, təsdiq gözləyir). */
        var tryReg = function (n) {
          return B.register(regPayload).then(function (r) {
            if (n > 0 && (!r || (!r.ok && (r.err === 'db_write_failed' || r.err === 'network')))) {
              return new Promise(function (res) { setTimeout(res, 800); }).then(function () {
                return tryReg(n - 1).then(function (r2) {
                  if (r2 && !r2.ok && r2.err === 'email_taken') {
                    return { ok: true, needsVerification: true, mailed: false, user: { email: email, role: 'student' } };
                  }
                  return r2;
                });
              });
            }
            return r;
          })['catch'](function () {
            if (n > 0) return new Promise(function (res) { setTimeout(res, 800); }).then(function () { return tryReg(n - 1); });
            return null;
          });
        };
        tryReg(1).then(done)['catch'](function () { done(null); });
      } else {
        /* GİRİŞDƏN ƏVVƏL per-user YERLİ keşi təmizlə. B.login içindəki refresh
           yalnız server cavabındakı açarları yeniləyir — yeni (və ya silinib
           yenidən yaradılmış, EYNİ e-poçtlu) hesabda abtr_user_student yoxdursa,
           köhnə keş qalıb «əvvəlki profil / şəxsi məlumatlar» göstərirdi.
           Təmizləsək, refresh qayıdan istifadəçinin datasını server-dən geri
           gətirir, yeni hesab isə boş başlayır. setLocal serverə yazmır. */
        try { if (window.AbtrBackend && window.AbtrBackend.setLocal) {
          window.AbtrBackend.setLocal('abtr_user_student', '{}');
          window.AbtrBackend.setLocal('abtr_user_teacher', '{}');
          window.AbtrBackend.setLocal('abtr_user_admin', '{}');
        } } catch (e) {}
        B.login(email, pass).then(done)['catch'](function () { done(null); });
      }
    }, false);

    /* Qoruyucu istifadəçini bura yönləndiribsə səbəbini göstər */
    (function showRedirectReason() {
      var m = /[?&]need=(giris|rol)/.exec(location.search);
      if (!m) return;
      var texts = {
        giris: 'Bu səhifə üçün giriş tələb olunur.',
        rol: 'Bu bölməyə girişiniz yoxdur — hesabınızın rolu uyğun deyil.'
      };
      var show = function () {
        var a = [].slice.call(document.querySelectorAll('a')).filter(function (x) {
          return /^(Student|Teacher|Admin)\.dc\.html/.test(x.getAttribute('href') || '');
        })[0];
        if (!a) return setTimeout(show, 400);   /* panel hələ render olunmayıb */
        notify(a, texts[m[1]], false);
      };
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', show);
      } else { show(); }
    })();
  })();

  /* =======================================================================
     İmtahan cavab açarı (9-cu bənd)
     -----------------------------------------------------------------------
     Sual bankı tələbəyə CAVABSIZ gəlir. İmtahan başlayanda serverdə sessiya
     açılır; düzgün cavablar YALNIZ təhvil anında verilir.
     keySync() sinxrondur, çünki submitExam sinxron işləyir — bu, imtahan
     başına yalnız BİR sorğudur (boot ilə eyni yanaşma).
     ======================================================================= */
  window.AbtrExamKey = {
    /* Server ilə EYNİ qayda: subj|type|qAz */
    fp: function (q) {
      if (!q) return '';
      return [q.subj || '', q.type || 'closed', String(q.qAz || q.q || '').trim()].join('|');
    },
    /* Son açılan sessiya. Panel id-ni öz daxilində saxlayır, amma
       nəticəni serverə göndərən qarmaq (hookResults) ona çata bilmir —
       ona görə burada da saxlayırıq. Markup-a TOXUNULMUR. */
    lastSid: null,
    begin: function (liveQ) {
      var self = this;
      var ids = (liveQ || []).map(function (q) { return self.fp(q); });
      return post('/exam/begin', { ids: ids })
        .then(function (r) {
          var id = (r && r.ok) ? r.sessionId : null;
          self.lastSid = id;
          return id;
        })
        ['catch'](function () { self.lastSid = null; return null; });
    },
    /* Təhvil anında sinxron açar — cavab gəlməsə null (panel öz məntiqi ilə davam edir) */
    /* answers: { <sual indeksi>: <cavab> } — açarla BİRLİKDƏ göndərilir ki,
       server balı öz bankı ilə hesablayıb sonra açarı versin. */
    keySync: function (sessionId, liveQ, answers) {
      if (!sessionId) return null;
      try {
        var qs = liveQ || [];
        var self = this; var ids = qs.map(function(q){ return self.fp(q); });
        var xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/exam/key', false);
        xhr.withCredentials = true;
        xhr.setRequestHeader('Content-Type', 'application/json');
        var ansArr = qs.map(function (q, i) { var a = answers ? answers[i] : undefined; return a === undefined ? null : a; });
        xhr.send(JSON.stringify({ sessionId: sessionId, ids: ids, answers: ansArr }));
        if (xhr.status < 200 || xhr.status >= 300) return null;
        var r = JSON.parse(xhr.responseText);
        return (r && r.ok) ? r.key : null;
      } catch (e) { return null; }
    }
  };

  /* Profil şifrə dəyişikliyi. Panel bunu YALNIZ localStorage-da edirdi
     (abtr_users içindəki açıq 'password' sahəsi) — server rejimində həmin
     açar ADMIN_WRITE olduğuna görə yazı rədd olunurdu: istifadəçi «oldu»
     görürdü, şifrə isə dəyişmirdi. */
  window.AbtrAuth = {
    changePassword: function (current, next) {
      return post('/auth/password', { current: current, next: next })
        .then(function (r) { return r || { ok: false, err: 'network' }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    }
  };

  /* Server tərəfli analiz — kontekst serverdə yığılır. */
  window.AbtrAnalyze = {
    run: function (kind, opts) {
      var body = Object.assign({ kind: kind }, opts || {});
      return post('/ai/analyze', body).then(function (r) {
        if (r && !r.ok && r.err === 'ai_quota_exceeded' && window.AbtrToast) {
          window.AbtrToast('Bu ayın AI limiti bitib. Administratordan əlavə kredit istəyin.', false);
        }
        return r || { ok: false, err: 'network' };
      })['catch'](function () { return { ok: false, err: 'network' }; });
    }
  };

  /* Müəllimin dəvət kodu — SERVERDƏ yaradılır və hesaba yazılır. */
  window.AbtrTeacherCode = {
    regen: function () {
      return post('/teacher/code', {})
        .then(function (r) { return r || { ok: false, err: 'network' }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    }
  };

  /* Müəllim qoşulma sorğusunu təsdiqləyir / rədd edir. Bağlantı serverdə
     qurulur — abtr_stuTeacher SERVER_ONLY-dir. */
  window.AbtrJoinDecide = {
    decide: function (email, approve) {
      return post('/teacher/join-decide', { email: email, approve: !!approve })
        .then(function (r) { return r || { ok: false, err: 'network' }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    }
  };

  /* Tələbə müəllim koduna görə qoşulur (profil xanası). */
  window.AbtrJoin = {
    byCode: function (code) {
      return post('/teacher/join', { code: code })
        .then(function (r) { return r || { ok: false, err: 'network' }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    }
  };

  /* ---------------- admin: e-poçt təsdiqi ----------------
     Server marşrutları onsuz da var idi (/api/admin/pending və
     /api/admin/verify-user) — panelin onlara çıxışı yox idi. */
  window.AbtrAdmin = {
    /* Təsdiq gözləyənlər. Xəta olarsa null — panel bunu 'server yoxdur' kimi göstərir. */
    pending: function () {
      return fetch('/api/admin/pending', { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (r) { return (r && r.ok) ? r.pending : null; })
        ['catch'](function () { return null; });
    },
    setSub: function (email, planCode, action) {
      return post('/admin/set-sub', { email: email, planCode: planCode, action: action || 'grant' })
        .then(function (r) { return { ok: !!(r && r.ok), err: r && r.err }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    },
    aiUsage: function () {
      return fetch('/api/admin/ai-usage', { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        ['catch'](function () { return null; });
    },
    aiCredit: function (email, usd) {
      return post('/admin/ai-credit', { email: email, usd: usd })
        .then(function (r) { return { ok: !!(r && r.ok), err: r && r.err, limitUsd: r && r.limitUsd }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    },
    /* Müəllim rolunu YALNIZ admin verir — qeydiyyat vermir. */
    setRole: function (email, role) {
      return post('/admin/set-role', { email: email, role: role })
        .then(function (r) { return { ok: !!(r && r.ok), err: r && r.err }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    },
    verify: function (email) {
      return post('/admin/verify-user', { email: email })
        .then(function (r) { return { ok: !!(r && r.ok), err: r && r.err }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    },
    /* BÜTÜN sualları sil (admin bankı + qlobal siyahı + müəllim bankları).
       Paketlər/tapşırıqlar/ödənişlər qalır. Yalnız serverdə mümkündür. */
    wipeQuestions: function () {
      return post('/admin/wipe-questions', {})
        .then(function (r) { return { ok: !!(r && r.ok), err: r && r.err, removed: (r && r.removed) || 0 }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    },
    /* Müəllim sual bankından TƏK sual sil (admin moderasiyası). */
    deleteTeacherQ: function (email, qid) {
      return post('/admin/teacher-q-del', { email: email, qid: qid })
        .then(function (r) { return { ok: !!(r && r.ok), err: r && r.err, removed: (r && r.removed) || 0 }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    },
    /* Regrade — admin təsdiqli yenidən-hesablama (Stage 4). */
    regradeScan: function (qid, reason) {
      return post('/admin/regrade/scan', { qid: qid, reason: reason || '' })
        .then(function (r) { return r || { ok: false, err: 'bad' }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    },
    regradeList: function () {
      return fetch('/api/admin/regrade/list', { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (r) { return { ok: !!(r && r.ok), requests: (r && r.requests) || [] }; })
        ['catch'](function () { return { ok: false, requests: [] }; });
    },
    /* Apply PRODUKSİYA təsdiqi tələb edir — confirm:true ayrıca ötürülür. */
    regradeApply: function (id, confirm) {
      return post('/admin/regrade/apply', { id: id, confirm: confirm === true })
        .then(function (r) { return r || { ok: false, err: 'bad' }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    },
    regradeReject: function (id) {
      return post('/admin/regrade/reject', { id: id })
        .then(function (r) { return r || { ok: false, err: 'bad' }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    },
    /* Rollback — tətbiq olunmuş regrade-i geri al (confirm:true tələb olunur). */
    regradeRollback: function (id, confirm) {
      return post('/admin/regrade/rollback', { id: id, confirm: confirm === true })
        .then(function (r) { return r || { ok: false, err: 'bad' }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    },
    /* ADMIN abunəlik ləğvi — hədəf istifadəçinin abunəsini dövr sonunda ləğv
       edir (confirm:true tələb olunur; entitlement dövr bitənə qədər qalır). */
    subCancel: function (email, confirm) {
      return post('/admin/sub/cancel', { email: email, confirm: confirm === true })
        .then(function (r) { return r || { ok: false, err: 'bad' }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    },
    /* Hesabları sil — scope: 'student' | 'teacher' | 'all' (adminlər qalır). */
    wipeUsers: function (scope) {
      return post('/admin/wipe-users', { scope: scope })
        .then(function (r) { return { ok: !!(r && r.ok), err: r && r.err, removed: (r && r.removed) || 0 }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    },
    /* İmtahan paketlərini sil — scope: 'admin' (tələbə paketləri) | 'teacher'. */
    wipePackages: function (scope) {
      return post('/admin/wipe-packages', { scope: scope })
        .then(function (r) { return { ok: !!(r && r.ok), err: r && r.err, removed: (r && r.removed) || 0 }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    },
    /* TƏK hesabı tam sil — e-poçt azad olur (moderasiya silinməsi sətri
       saxlayırdı, e-poçt «artıq var» qalırdı). */
    deleteUser: function (email) {
      return post('/admin/delete-user', { email: email })
        .then(function (r) { return { ok: !!(r && r.ok), err: r && r.err }; })
        ['catch'](function () { return { ok: false, err: 'network' }; });
    }
  };

  /* =======================================================================
     AI (6-cı bənd) — window.claude shim
     -----------------------------------------------------------------------
     Panellər `window.claude.complete(...)` çağırır. Bu funksiya Design
     Component host-una məxsusdur və adi domendə YOXDUR — ona görə bütün AI
     funksiyaları səssizcə hazır cavablara düşürdü.
     Burada onu server proxy-sinə yönləndiririk. API açarı serverdə qalır.
     Panel kodu dəyişmir — eyni imza, eyni Promise<string> cavabı.
     ======================================================================= */
  (function aiShim() {
    if (window.claude && typeof window.claude.complete === 'function') return;  /* host verib */

    var status = { configured: false, allowed: false, checked: false };
    fetch('/api/ai/status', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (r) { status.configured = !!(r && r.configured); status.allowed = !!(r && r.allowed); status.checked = true; })
      ['catch'](function () { status.checked = true; });

    window.claude = window.claude || {};
    /* İkinci arqument: { feature: 'RESULT_ANALYSIS' } — istifadə hesabatı
       üçün. Verilməsə server CHAT sayır (köhnə çağırışlar pozulmur). */
    window.claude.complete = function (request, opts) {
      var body = { request: request };
      if (opts && opts.feature) body.feature = opts.feature;
      return post('/ai/complete', body).then(function (r) {
        if (r && r.ok) return r.text;
        if (r && r.err === 'ai_quota_exceeded' && window.AbtrToast) {
          window.AbtrToast('Bu ayın AI limiti bitib ($' + (r.limitUsd || 5) + '). Administratordan əlavə kredit istəyin.', false);
        }
        var e = new Error(r && r.err ? r.err : 'ai_failed');
        e.code = r && r.err;
        throw e;
      });
    };
    window.claude.status = function () { return status; };
    window.AbtrAI = { status: function () { return status; } };
  })();

  /* =======================================================================
     Şəkil/audio yükləmə (8-ci bənd)
     -----------------------------------------------------------------------
     Əvvəl: base64 data-URL birbaşa state blobuna → db.json şişirdi.
     İndi:  yazıdan əvvəl data-URL-lər serverə yüklənir, yerinə URL qoyulur.
     Frontend dəyişmir — <img src> hər ikisini qəbul edir.
     ======================================================================= */
  (function uploadHook() {
    var DB = window.AbtrDB;
    if (!DB || !B.setLocal) return;
    var MEDIA_KEYS = { abtr_admin: 1, abtr_teacher: 1 };
    var RE = /"data:(image|audio)\/[^;"]+;base64,[^"]+"/g;

    var _set = DB.setItem.bind(DB);
    DB.setItem = function (k, v) {
      if (!MEDIA_KEYS[k] || typeof v !== 'string' || v.indexOf('data:') < 0) return _set(k, v);

      var found = v.match(RE);
      if (!found || !found.length) return _set(k, v);

      /* 1) UI dərhal işləsin: lokal cache-ə xam variantı yaz (serverə YOX) */
      B.setLocal(k, v);

      /* 2) fonda yüklə və təmizlənmiş variantı serverə göndər */
      var urls = found.map(function (s) { return s.slice(1, -1); });
      var uniq = urls.filter(function (u, i) { return urls.indexOf(u) === i; });

      post('/upload', { files: uniq }).then(function (r) {
        if (!r || !r.ok) return;
        var map = {};
        r.files.forEach(function (f, i) { if (f && f.ok) map[uniq[i]] = f.url; });
        if (!Object.keys(map).length) return;
        var cleaned = v;
        Object.keys(map).forEach(function (d) { cleaned = cleaned.split(d).join(map[d]); });
        _set(k, cleaned);          /* indi serverə kiçik, URL-li variant gedir */
      })['catch'](function () { /* yükləmə alınmadı — data-URL lokal qalır */ });
    };
  })();

  /* ---------------- offline göstəricisi ---------------- */
  window.addEventListener('online', function () { B.online = true; refresh([]); });
  window.addEventListener('offline', function () { B.online = false; });
})();
