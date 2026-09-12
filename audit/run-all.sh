#!/usr/bin/env bash
# Bütün audit süpürmələrini sıra ilə işlədir.
# İstifadə:  QA_PW=... AUDIT_PORT=5310 bash audit/run-all.sh
set -u
pass=0; fail=0
for f in audit/sweep*.js; do
  out=$(node "$f" 2>&1)
  echo "$out" | grep -E "✗" || true
  line=$(echo "$out" | grep -oE "SÜPÜRGƏ [0-9]+: [0-9]+ keçdi, [0-9]+ uğursuz" | tail -1)
  [ -n "$line" ] && echo "  $line"
  p=$(echo "$line" | grep -oE "[0-9]+ keçdi" | grep -oE "[0-9]+"); f2=$(echo "$line" | grep -oE "[0-9]+ uğursuz" | grep -oE "[0-9]+")
  pass=$((pass + ${p:-0})); fail=$((fail + ${f2:-0}))
done
echo "──────────────────────────────────────────"
echo "  CƏMİ: $pass keçdi, $fail uğursuz"
[ "$fail" -eq 0 ] || exit 1
