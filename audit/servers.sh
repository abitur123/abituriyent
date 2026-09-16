#!/usr/bin/env bash
# =============================================================================
# Audit mühitinin serverləri
# -----------------------------------------------------------------------------
# Üç ayrı server, üç ayrı BAZA. Heç biri canlı Supabase-ə toxunmur —
# hamısı yerli JSON faylıdır (ABTR_DATA_DIR).
#
#   audit (5174)  süpürgələr üçün. QA hesabları buradadır.
#   perf  (5175)  performans və miqyas ölçmələri üçün (minlərlə saxta hesab).
#   dev   (5173)  adi baxış üçün (server/data).
#
# NİYƏ ARQUMENT VAR: PORT env dəyişənidir və proses siyahısında GÖRÜNMÜR,
# ona görə porta görə seçib dayandırmaq mümkün deyildi — bir dəfə səhvən
# işləyən audit serverini dayandırıb süpürgələri yarımçıq qoydum.
# İndi hər biri `--abtr-role=<ad>` ilə başlayır (server onu oxumur,
# sadəcə komanda sətrində görünsün deyə).
#
# NİYƏ HƏDLƏR BOŞALDILIR: süpürgələr eyni QA hesablarını paylaşır və
# bir-birinin ardınca yüzlərlə sorğu göndərir — məhdudiyyətlər onların
# ÖZ yükündən işə düşür, məhsulun nasazlığından yox.
#   RL_SUBMIT_MAX     təhvil həddi (paralel təhvil sınayan süpürgələr üçün)
#   RL_LOGIN_LOCK_MS  giriş kilidi 15 dəqiqə → 8 saniyə
# Bunların ÖZ düzgünlüyü ayrıca yoxlanılır:
#   server/keycap.test.js (təhvil həddi), server/test.js (brute-force kilidi)
#
# İstifadə:
#   bash audit/servers.sh          # üçü də
#   bash audit/servers.sh audit    # yalnız biri
#   bash audit/servers.sh stop
# =============================================================================
set -u
DATA_ROOT="${ABTR_AUDIT_DATA:-${TMPDIR:-/tmp}/abtr-audit}"
LOG_DIR="$DATA_ROOT/logs"
mkdir -p "$DATA_ROOT/auditdata" "$DATA_ROOT/perfdata" "$LOG_DIR"

kill_one() {
  powershell -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { \$_.CommandLine -like '*--abtr-role=$1*' } | ForEach-Object { Stop-Process -Id \$_.ProcessId -Force }" 2>/dev/null
}
wait_up() {  # $1 = url
  for i in $(seq 1 25); do
    C=$(curl -s -o /dev/null -w "%{http_code}" "$1" 2>/dev/null)
    [ "$C" = "200" ] && break
  done
  echo "$C"
}

start_audit() {
  kill_one audit; rm -f "$DATA_ROOT/auditdata/db.lock"
  (PORT=5174 ABTR_DATA_DIR="$DATA_ROOT/auditdata" \
    RL_SUBMIT_MAX=1000 RL_LOGIN_LOCK_MS=8000 \
    node server/server.js --abtr-role=audit > "$LOG_DIR/audit.log" 2>&1 &)
  # Baza yolunu MÜTLƏQ çap edirik: DATA_ROOT `TMPDIR`-dən qurulur və hər
  # shell-də fərqli çıxa bilir. 16.09.2026-da məhz buna görə server səssizcə
  # BAŞQA (təzə seed edilmiş) bazaya düşdü — QA hesabları və sual bankı yox
  # idi, süpürgələr isə «reqressiya» kimi görünən 16 uğursuzluq verdi.
  echo "audit(5174)=$(wait_up http://127.0.0.1:5174/)  baza=$DATA_ROOT/auditdata"
}
start_perf() {
  kill_one perf; rm -f "$DATA_ROOT/perfdata/db.lock"
  (PORT=5175 ABTR_DATA_DIR="$DATA_ROOT/perfdata" \
    RL_API_MAX=100000 RL_LOGIN_MAX=100000 RL_GUEST_WRITE_MAX=100000 RL_SUBMIT_MAX=100000 \
    node server/server.js --abtr-role=perf > "$LOG_DIR/perf.log" 2>&1 &)
  echo "perf(5175)=$(wait_up http://127.0.0.1:5175/api/state)"
}
start_dev() {
  kill_one dev; rm -f server/data/db.lock
  (node server/server.js --abtr-role=dev > "$LOG_DIR/dev.log" 2>&1 &)
  echo "dev(5173)=$(wait_up http://127.0.0.1:5173/)"
}

case "${1:-all}" in
  audit) start_audit ;;
  perf)  start_perf ;;
  dev)   start_dev ;;
  stop)  kill_one audit; kill_one perf; kill_one dev; echo "dayandırıldı" ;;
  *)     start_audit; start_perf; start_dev ;;
esac
