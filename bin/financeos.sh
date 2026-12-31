#!/bin/bash
# Builds FinanceOS and keeps it running on this Mac. The files in the mac folder call it.
#
#   start       open FinanceOS, starting or updating it first if needed
#   restart     always restart
#   rebuild     restart, and build everything again from scratch
#   build       only build, so the next restart takes seconds
#   stop        stop until the next start, or the next time you log in
#   status      what's running, and where your data and logs are
#   backup      save a copy of your data now
#   demo        run a second copy, with made-up data, on port 3001
#   erase       delete all your data, after saving a backup
#
# FinanceOS doesn't run from this folder. macOS stops background services from reading the
# Desktop, Documents and Downloads, and iCloud can move files off this Mac. So this folder holds
# the source, and the running copy, your data and the logs live in your Library folder.

set -u -o pipefail
umask 077
USER_PATH="$PATH"
PATH=/usr/bin:/bin:/usr/sbin:/sbin

SOURCE="$(cd "$(dirname "$0")/.." && pwd -P)"
BASE="${FINANCEOS_HOME:-$HOME/Library/Application Support/FinanceOS}"
LOGS="${FINANCEOS_LOGS:-$HOME/Library/Logs/FinanceOS}"
AGENTS="${FINANCEOS_AGENTS:-$HOME/Library/LaunchAgents}"
PORT="${FINANCEOS_PORT:-3000}"

# The name macOS knows it by. If FinanceOS already runs here under another one, that is kept, so there are never two.
LABEL="${FINANCEOS_LABEL:-$(grep -lsF "<string>$BASE/FinanceOS</string>" "$AGENTS"/*.plist | head -1 | sed 's|.*/||; s|\.plist$||')}"
LABEL="${LABEL:-com.financeos.app}"
PLIST="$AGENTS/$LABEL.plist"

URL="http://localhost:$PORT"
DOMAIN="gui/$UID"
BUILD="$BASE/build"             # a copy of the source, with its packages
APP="$BASE/app"                 # the version that's running
DB="$BASE/data/finance.db"
BACKUPS="$BASE/backups"
RUNNER="$BASE/FinanceOS"        # what macOS starts; its name is what Login Items shows
SERVER_LOG="$LOGS/server.log"
BUILD_LOG="$LOGS/build.log"
CONFIG="package.json package-lock.json next.config.js postcss.config.js tailwind.config.ts tsconfig.json"
NODE=""
CHILD=""

# ---- talking to you -------------------------------------------------------------------------

say() { printf '%s\n' "$*"; }
interactive() { [ -t 0 ] && [ -t 1 ]; }
pause() { interactive && { printf '\nPress any key to close this window. '; read -n 1 -s -r; printf '\n'; }; return 0; }
fail() { printf '\n%s\n' "$*"; pause; exit 1; }
ask() { local a; interactive || return 1; printf '%s (y/n) ' "$1"; read -r a; case "$a" in y|Y|yes|Yes) return 0;; esac; return 1; }

# Runs something slow with a line of dots, and sends its output to the build log.
quietly() {
  local what="$1" code; shift
  printf '%s' "$what"
  "$@" </dev/null >>"$BUILD_LOG" 2>&1 & CHILD=$!
  while kill -0 "$CHILD" 2>/dev/null; do printf '.'; sleep 1; done
  wait "$CHILD"; code=$?; CHILD=""
  if [ $code -eq 0 ]; then printf ' done\n'; else printf ' failed\n'; fi
  return $code
}

# Only one window at a time gets to change things.
take_lock() {
  local lock="$BASE/.lock" other
  mkdir -p "$BASE" "$LOGS" || fail "Couldn't create $BASE."
  if ! mkdir "$lock" 2>/dev/null; then
    other="$(cat "$lock/pid" 2>/dev/null)"
    if [ -n "$other" ] && ps -o command= -p "$other" 2>/dev/null | grep -q financeos; then
      fail "Another window is already working on FinanceOS. Let that one finish first."
    fi
  fi
  echo $$ > "$lock/pid"
  trap 'if [ -n "$CHILD" ]; then pkill -P "$CHILD"; kill "$CHILD" 2>/dev/null; fi; rm -rf "$BASE/.lock"' EXIT
  trap 'exit 130' INT TERM HUP
}

# ---- Node.js and your settings --------------------------------------------------------------

find_node() {
  local n
  for n in "$(PATH="${USER_PATH:-$PATH}" command -v node 2>/dev/null)" /usr/local/bin/node /opt/homebrew/bin/node "$HOME/.volta/bin/node" "$HOME"/.nvm/versions/node/*/bin/node; do
    if [ -x "$n" ] && "$n" -e 'const [a, b] = process.versions.node.split("."); process.exit(a > 20 || (a == 20 && b >= 9) ? 0 : 1)' 2>/dev/null; then NODE="$n"; return 0; fi
  done
  return 1
}
need_node() { find_node || fail "FinanceOS needs Node.js 20.9 or newer. Install it from https://nodejs.org, then try again."; }

setting() { env -i "$NODE" --env-file="$SOURCE/.env" -p 'process.env[process.argv[1]] ?? ""' "$1" 2>/dev/null; }

# Changes one line of .env and leaves the rest alone.
save_setting() {
  VALUE="$2" "$NODE" -e '
    const fs = require("fs"), [, file, name] = process.argv, line = `${name}="${process.env.VALUE}"`;
    const text = fs.readFileSync(file, "utf8"), old = new RegExp(`^${name}=.*$`, "m");
    fs.writeFileSync(file, old.test(text) ? text.replace(old, () => line) : text.replace(/\n*$/, "\n") + line + "\n");
  ' "$SOURCE/.env" "$1"
}

check_settings() {
  local secret password
  # A newer download of this folder carries on with the settings that are in use.
  [ -f "$SOURCE/.env" ] || cp "$APP/.env" "$SOURCE/.env" 2>/dev/null || cp "$SOURCE/.env.example" "$SOURCE/.env" || fail "Couldn't create the .env file."
  chmod 600 "$SOURCE/.env"
  secret="$(setting AUTH_SECRET)"
  if [ "${#secret}" -lt 16 ] || [ "$secret" = "a-long-random-string" ]; then save_setting AUTH_SECRET "$(openssl rand -hex 32)"; fi
  password="$(setting APP_PASSWORD)"
  if [ -n "$password" ] && [ "$password" != changeme ]; then return 0; fi
  interactive || fail "Set APP_PASSWORD in $SOURCE/.env first."
  while :; do
    printf 'Choose a password for FinanceOS: '; read -r -s password; printf '\n'
    case "$password" in *[\'\"\\\$\`\ ]*) say 'Please leave out spaces, quotes, $ and \.'; continue;; esac
    if [ "${#password}" -ge 8 ]; then break; fi
    say "Please use at least 8 characters."
  done
  save_setting APP_PASSWORD "$password"
}

# ---- stopping, and only ever our own processes ----------------------------------------------

# Whether a process is running from one of our folders.
is_ours() {
  local dir; dir="$(lsof -a -p "$1" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')"
  case "$dir/" in "$SOURCE"/*|"$BASE"/*) return 0;; esac
  return 1
}

stop_processes() {
  local i p alive
  [ $# -gt 0 ] || return 0
  kill "$@" 2>/dev/null
  for i in $(seq 24); do
    alive=""; for p in "$@"; do if kill -0 "$p" 2>/dev/null; then alive=1; fi; done
    [ -n "$alive" ] || return 0
    sleep 0.25
  done
  kill -9 "$@" 2>/dev/null; sleep 0.5
}

listeners() { lsof -nP -t -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null; }

service_loaded() { launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; }

stop_service() {
  local i pid
  if service_loaded; then
    launchctl bootout "$DOMAIN/$LABEL" >/dev/null 2>&1
    for i in $(seq 40); do service_loaded || break; sleep 0.25; done
  fi
  for pid in $(listeners); do if is_ours "$pid"; then stop_processes "$pid"; fi; done
}

# Another program on our port is never stopped without asking.
check_port() {
  local pid others=""
  for pid in $(listeners); do if ! is_ours "$pid"; then others="$others $pid"; fi; done
  [ -n "$others" ] || return 0
  say "Another program is using port $PORT, which FinanceOS needs:"
  for pid in $others; do say "  $(ps -o comm= -p "$pid" | sed 's|.*/||') (process $pid), running in $(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')"; done
  # shellcheck disable=SC2086
  if ask "Stop it?"; then stop_processes $others; else fail "Quit that program, then try again."; fi
}

# ---- your data ------------------------------------------------------------------------------

is_healthy_db() { [ "$(sqlite3 "$1" 'PRAGMA integrity_check' 2>/dev/null)" = ok ]; }

copy_db() {
  rm -f "$2"
  sqlite3 -readonly "$1" '.timeout 15000' ".backup '$2'" >>"$BUILD_LOG" 2>&1 && is_healthy_db "$2" && return 0
  rm -f "$2"; return 1
}

backup() {
  local file; file="$BACKUPS/finance-$(date +%Y-%m-%d-%H%M%S).db"
  if [ ! -s "$DB" ]; then return 0; fi
  mkdir -p "$BACKUPS"
  copy_db "$DB" "$file" || return 1
  # The newest 30 stay. One more copy goes in this folder, which iCloud or Time Machine may cover.
  ls -1t "$BACKUPS"/finance-*.db | tail -n +31 | while IFS= read -r file; do rm -f "$file"; done
  mkdir -p "$SOURCE/backups" && cp "$(ls -1t "$BACKUPS"/finance-*.db | head -1)" "$SOURCE/backups/finance-latest.db"
  return 0
}

prisma() { ( cd "$BUILD" && "$NODE" node_modules/prisma/build/index.js "$@" ) </dev/null >>"$BUILD_LOG" 2>&1; }

# Adds any new tables or columns. Prisma refuses anything that would lose data.
update_tables() { if [ -d "$BUILD/node_modules/prisma" ]; then DATABASE_URL="file:$1" prisma db push --skip-generate; fi; }

# ---- building -------------------------------------------------------------------------------

# Changes whenever the code does.
fingerprint() {
  # shellcheck disable=SC2086
  ( cd "$SOURCE" && find src public prisma $CONFIG -type f \( -name '*.db*' -prune -o ! -name .DS_Store -print0 \) | LC_ALL=C sort -z | xargs -0 shasum && uname -m ) 2>>"$BUILD_LOG" | shasum | cut -c1-12
}

copy_source() {
  mkdir -p "$BUILD/prisma"
  # shellcheck disable=SC2086
  ( cd "$SOURCE" && rsync -a --delete --exclude .DS_Store src public "$BUILD/" && rsync -a --delete --include '*.ts' --include schema.prisma --exclude '*' prisma/ "$BUILD/prisma/" && cp $CONFIG "$BUILD/" )
}

install_packages() {
  local want have; want="$(cat "$BUILD/package-lock.json" | shasum | cut -c1-12)-$(uname -m)"; have="$(cat "$BUILD/node_modules/.financeos" 2>/dev/null)"
  if [ "$want" = "$have" ]; then return 0; fi
  quietly "Downloading what FinanceOS needs" run_npm || { say "Are you online? The download has to finish once, after that it isn't needed."; return 1; }
  echo "$want" > "$BUILD/node_modules/.financeos"
}
run_npm() { cd "$BUILD" && PATH="$(dirname "$NODE"):$PATH" npm ci --no-audit --no-fund --loglevel=error; }

run_build() {
  cd "$BUILD" || return 1
  export NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 DATABASE_URL="file:$BUILD/none.db" PATH="$(dirname "$NODE"):$PATH"
  "$NODE" node_modules/prisma/build/index.js generate && "$NODE" node_modules/next/dist/bin/next build
}

# Makes the new version next to the running one, which carries on until this has worked.
make_version() {
  local new="$BASE/app.new"
  echo "=== $(date '+%Y-%m-%d %H:%M:%S') building $1 with node $("$NODE" --version)" >> "$BUILD_LOG"
  if [ "$(df -k "$BASE" | awk 'NR==2 {print $4}')" -lt 2000000 ]; then say "This needs 2 GB of free space on your Mac."; return 1; fi
  copy_source 2>>"$BUILD_LOG" || { say "Some files in this folder couldn't be read. If they're still in iCloud, open the folder in Finder and let them download."; return 1; }
  install_packages || return 1
  quietly "Building FinanceOS (about a minute)" run_build || return 1
  rm -rf "$new"
  cp -Rc "$BUILD/.next/standalone" "$new" && cp -Rc "$BUILD/.next/static" "$new/.next/static" && cp -Rc "$BUILD/public" "$new/public" && [ -f "$new/server.js" ] && echo "$1" > "$new/.build" || return 1
  rm -rf "$BUILD/.next" # several hundred MB that isn't needed any more
}

# ---- running --------------------------------------------------------------------------------

xml() { printf '%s' "$1" | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g'; }

write_service() {
  local host; host="$(setting FINANCEOS_HOST)"
  cat > "$RUNNER.new" <<RUN
#!/bin/bash
# What macOS starts when you log in. bin/financeos.sh writes this file, so changes here are lost.
$(declare -f find_node)
umask 077
log=$(printf %q "$SERVER_LOG")
if [ "\$(/usr/bin/stat -f %z "\$log" 2>/dev/null || echo 0)" -gt 2000000 ]; then mv -f "\$log" "\$log.old"; fi
exec >>"\$log" 2>&1
NODE=$(printf %q "$NODE")
[ -x "\$NODE" ] || find_node || { echo "Node.js is missing. Install it from https://nodejs.org."; exit 1; }
cd $(printf %q "$APP") || exit 1
export NODE_ENV=production PORT=$PORT HOSTNAME=$(printf %q "${host:-127.0.0.1}") DATABASE_URL=$(printf %q "file:$DB") FINANCEOS_BUILD="\$(cat .build)"
echo "--- \$(date '+%Y-%m-%d %H:%M:%S') starting version \$FINANCEOS_BUILD"
exec "\$NODE" server.js
RUN
  chmod 700 "$RUNNER.new" && mv -f "$RUNNER.new" "$RUNNER"
  mkdir -p "$(dirname "$PLIST")"
  cat > "$PLIST.new" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$(xml "$LABEL")</string>
  <key>ProgramArguments</key><array><string>$(xml "$RUNNER")</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>ExitTimeOut</key><integer>10</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardErrorPath</key><string>$(xml "$SERVER_LOG")</string>
</dict>
</plist>
PLIST
  plutil -lint -s "$PLIST.new" && mv -f "$PLIST.new" "$PLIST"
}

start_service() {
  local i
  launchctl enable "$DOMAIN/$LABEL" >/dev/null 2>&1
  for i in $(seq 8); do
    if launchctl bootstrap "$DOMAIN" "$PLIST" >>"$BUILD_LOG" 2>&1 || service_loaded; then return 0; fi
    sleep 1
  done
  say "macOS didn't let FinanceOS start by itself at login, so it will run until you log out."
  say "To allow it, open System Settings > General > Login Items, and turn on FinanceOS under Allow in the Background."
  nohup "$RUNNER" >/dev/null 2>&1 &
}

is_up() { curl -fsS --max-time 3 "$URL/api/health" 2>/dev/null | grep -q "\"ok\":true,\"build\":\"$1\""; }
wait_until_up() { local i; for i in $(seq 80); do if is_up "$1"; then return 0; fi; sleep 0.5; done; return 1; }

show() { if [ -z "${FINANCEOS_NO_BROWSER:-}" ]; then open "$URL"; fi; }

bring_up() {
  local want have fresh=""
  take_lock; need_node; check_settings; check_port
  have="$(cat "$APP/.build" 2>/dev/null)"
  want="$(fingerprint)" || want=""
  # So developer tools run from this folder see the same data.
  if [ "$(setting DATABASE_URL)" != "file:$DB" ]; then save_setting DATABASE_URL "file:$DB"; fi
  if [ "$1" = start ] && [ -n "$have" ] && [ "$want" = "$have" ] && cmp -s "$SOURCE/.env" "$APP/.env" && is_up "$have"; then say "FinanceOS is already running at $URL"; show; return 0; fi

  if [ "$1" = rebuild ]; then say "Clearing the last build..."; rm -rf "$BUILD/.next" "$BUILD/node_modules"; fi
  if [ "$1" = rebuild ] || [ -z "$want" ] || [ "$want" != "$have" ]; then
    if [ "$1" != rebuild ] && [ -n "$want" ] && [ "$(cat "$BASE/app.new/.build" 2>/dev/null)" = "$want" ]; then fresh=1 # already built
    elif [ -n "$want" ] && make_version "$want"; then fresh=1
    elif [ -n "$have" ]; then say "The new version couldn't be built, so FinanceOS is staying on the last one that worked."; say "The reason is at the end of $BUILD_LOG"; want="$have"
    else fail "FinanceOS couldn't be built. The reason is at the end of $BUILD_LOG"; fi
  fi

  say "Starting FinanceOS..."
  trap '' INT TERM HUP # closing the window during the next few seconds would leave nothing running
  stop_service
  mkdir -p "$(dirname "$DB")"
  backup || say "Couldn't save a backup this time. Details are in $BUILD_LOG"
  if ! update_tables "$DB"; then
    if [ -z "$fresh" ] || [ -z "$have" ]; then fail "The database couldn't be updated. Details are in $BUILD_LOG"; fi
    say "The database couldn't be updated for the new version, so FinanceOS is staying on the last one."; rm -rf "$BASE/app.new"; fresh=""; want="$have"
  fi
  chmod 600 "$DB"
  if [ -n "$fresh" ]; then
    rm -rf "$BASE/app.old"; if [ -d "$APP" ]; then mv "$APP" "$BASE/app.old"; fi
    mv "$BASE/app.new" "$APP"
  fi
  install -m 600 "$SOURCE/.env" "$APP/.env"
  write_service && start_service

  if ! wait_until_up "$want"; then
    if [ -n "$fresh" ] && [ -d "$BASE/app.old" ]; then
      say "The new version didn't start, so I'm going back to the last one that worked."
      stop_service; rm -rf "$BASE/app.broken"; mv "$APP" "$BASE/app.broken"; mv "$BASE/app.old" "$APP"; start_service
      if wait_until_up "$have"; then show; fail "FinanceOS is running that version at $URL. What went wrong with the new one is in $SERVER_LOG"; fi
    fi
    say ""; tail -n 15 "$SERVER_LOG"
    fail "FinanceOS didn't start properly. The lines above are the end of $SERVER_LOG"
  fi
  rm -rf "$BASE/app.old" "$BASE/app.broken" "$BASE/app.new"
  say ""
  say "FinanceOS is running at $URL"
  say "It starts by itself when you log in. You can close this window."
  show
}

# ---- the commands ---------------------------------------------------------------------------

status() {
  local have started; have="$(cat "$APP/.build" 2>/dev/null)"
  if [ -z "$have" ]; then say "FinanceOS isn't set up yet. Double-click Start FinanceOS."; return 0; fi
  if is_up "$have"; then
    started="$(ps -o lstart= -p "$(listeners | head -1)" 2>/dev/null)"
    say "FinanceOS is running at $URL, since ${started:-just now}"
  else say "FinanceOS isn't running. Double-click Start FinanceOS."; fi
  if [ ! -f "$PLIST" ]; then say "It isn't set to start at login."; fi
  say "  Data     $DB"
  say "  Backups  $BACKUPS ($(ls -1 "$BACKUPS" 2>/dev/null | grep -c '\.db$') saved)"
  say "  Logs     $LOGS"
}

demo() {
  local db="$BASE/demo/demo.db"
  need_node; if [ ! -f "$APP/server.js" ]; then fail "Start FinanceOS once first, then run the demo."; fi
  mkdir -p "$BASE/demo"; rm -f "$db"
  say "Making up some data..."
  update_tables "$db" && ( cd "$BUILD" && DATABASE_URL="file:$db" "$NODE" node_modules/tsx/dist/cli.mjs prisma/seed.ts ) || fail "The demo couldn't be set up. Details are in $BUILD_LOG"
  say "The demo is at http://localhost:3001 with your usual password. Your own data isn't touched."
  say "Press Control-C to stop it."
  cd "$APP" || exit 1
  # No bank keys, so nothing real can get in.
  export NODE_ENV=production PORT=3001 HOSTNAME=127.0.0.1 DATABASE_URL="file:$db" FINANCEOS_BUILD=demo AUTO_SYNC_HOURS=0 PLAID_CLIENT_ID= PLAID_PRODUCTION_SECRET= PLAID_SANDBOX_SECRET= KRAKEN_API_KEY= KRAKEN_API_SECRET=
  exec "$NODE" server.js
}

erase() {
  local a
  take_lock; need_node
  if [ ! -s "$DB" ]; then fail "There's no data to delete."; fi
  interactive || fail "Run this in a Terminal window."
  say "This deletes every account, transaction, budget and goal in FinanceOS."
  printf 'Type erase to go ahead: '; read -r a
  if [ "$a" != erase ]; then fail "Nothing was deleted."; fi
  backup || fail "Couldn't save a backup first, so nothing was deleted."
  stop_service; rm -f "$DB" "$DB-journal" "$DB-wal" "$DB-shm"
  update_tables "$DB"; start_service
  say "Everything is deleted. The backup is the newest file in $BACKUPS"
  pause
}

case "${1:-start}" in
  start|restart|rebuild) bring_up "${1:-start}";;
  build) take_lock; need_node; want="$(fingerprint)" && make_version "$want" || fail "FinanceOS couldn't be built. The reason is at the end of $BUILD_LOG";;
  stop) take_lock; stop_service; say "FinanceOS is stopped. It starts again when you log in, or when you double-click Start FinanceOS.";;
  status) status;;
  backup) take_lock; backup && say "Saved to $BACKUPS" || fail "The backup failed. Details are in $BUILD_LOG";;
  demo) demo;;
  erase) erase;;
  *) sed -n '2,/^$/s/^# \{0,1\}//p' "$0";;
esac
