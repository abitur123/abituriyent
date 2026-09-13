#!/usr/bin/env bash
# Bütün audit süpürmələrini sıra ilə işlədir.
# İstifadə:  QA_PW=... AUDIT_PORT=5310 bash audit/run-all.sh
#
# QEYD: fuzz süpürgəsi /api/auth/login-a yüzlərlə sorğu göndərir və
# brute-force qorumasını İP ÜZRƏ işə salır (retryAfter ~14 dəqiqə).
# Bu, qorumanın DÜZGÜN işləməsidir, amma ondan sonra gələn süpürgələr
# girişdən başladığı üçün hamısı 429 alıb «uğursuz» görünürdü — halbuki
# bu, auditin öz yükü idi, reqressiya deyil.
# Ona görə: fuzz ƏN SONA qoyulur, süpürgələr arasında qısa fasilə verilir,
# 429 görünərsə süpürgə bir dəfə təkrarlanır.
set -u
pass=0; fail=0
COOLDOWN="${AUDIT_COOLDOWN:-12}"

nap() { node -e "setTimeout(function(){process.exit(0);}, $1);"; }

ORDER=""
LAST=""
for f in audit/sweep*.js; do
  case "$f" in
    *fuzz*) LAST="$LAST $f" ;;
    *)      ORDER="$ORDER $f" ;;
  esac
done

for f in $ORDER $LAST; do
  out=$(node "$f" 2>&1)
  if echo "$out" | grep -q "rate_limited\|too_many_attempts"; then
    echo "  … $f: sürət məhdudiyyəti (auditin öz yükü) — gözlənilir və təkrarlanır"
    nap 70000
    out=$(node "$f" 2>&1)
  fi
  echo "$out" | grep -E "✗" || true
  line=$(echo "$out" | grep -oE "SÜPÜRGƏ [0-9]+: [0-9]+ keçdi, [0-9]+ uğursuz" | tail -1)
  [ -n "$line" ] && echo "  $line"
  p=$(echo "$line" | grep -oE "[0-9]+ keçdi" | grep -oE "[0-9]+")
  f2=$(echo "$line" | grep -oE "[0-9]+ uğursuz" | grep -oE "[0-9]+")
  pass=$((pass + ${p:-0})); fail=$((fail + ${f2:-0}))
  nap "${COOLDOWN}000"
done
echo "──────────────────────────────────────────"
echo "  CƏMİ: $pass keçdi, $fail uğursuz"
[ "$fail" -eq 0 ] || exit 1
