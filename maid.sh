#!/usr/bin/env bash
# Open a Markdown file in Maid.
# A file manager "Open with" passes the file as the first argument:
#   maid.sh /path/to/notes.md
#   maid.sh "file:///path/to/notes.md"
#
# Maid starts as the release build. If there is no release build yet, it is
# built first, which takes a few minutes once. Options, before any file:
#   --dev      run `npm run tauri dev` instead (starts the Vite server on :5173
#              if it isn't up). Use this when working on the code.
#   --rebuild  rebuild the release build from the current source, then start it
#   --new      open another window even if Maid is already running
#
# If Maid is already running and this launch names a file, the path is
# handed to that window. A launch with no file, or with --new, opens
# another window.
#
# Settings are always project-local: ./config (config.yaml, .env, ai_log.csv,
# recent.json). Maid never uses ~/.config/Maid. Override with MAID_CONFIG_DIR.

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Settings, the API key (.env), the AI log, and the recent-files list live in
# the project's config folder. Set MAID_CONFIG_DIR yourself to use another one.
export MAID_CONFIG_DIR="${MAID_CONFIG_DIR:-$root/config}"

release="$root/src-tauri/target/release/maid"
dev_url="http://127.0.0.1:5173"
vite_log="$root/.maid-vite.log"

mode=release
rebuild=0
new_instance=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dev) mode=dev ;;
    --rebuild) rebuild=1 ;;
    --new) new_instance=1 ;;
    --) shift; break ;;
    *) break ;;
  esac
  shift
done

if [[ "$mode" == dev && "$rebuild" == 1 ]]; then
  echo "Maid: --rebuild builds the release version and cannot be combined with --dev" >&2
  exit 2
fi

# Say something where there is no terminal, such as a launch from a file manager.
tell() {
  echo "Maid: $1" >&2
  if [[ ! -t 2 ]] && command -v notify-send >/dev/null 2>&1; then
    notify-send "Maid" "$1" || true
  fi
}

build_release() {
  tell "Building the release version. This takes a few minutes."
  cd "$root"
  # Maid's own build settings apply, not a shared cargo target directory.
  env -u CARGO_TARGET_DIR npm run tauri build >&2
  if [[ ! -x "$release" ]]; then
    tell "The release build did not produce $release"
    exit 1
  fi
}

# Newer source than the release binary means edits that it does not contain.
release_is_stale() {
  [[ -n "$(find "$root/src" "$root/themes" "$root/public" "$root/src-tauri/src" \
    "$root/index.html" "$root/package.json" "$root/vite.config.ts" \
    "$root/src-tauri/Cargo.toml" "$root/src-tauri/tauri.conf.json" \
    -type f -newer "$release" -print -quit 2>/dev/null)" ]]
}

# `running` is the path of the Maid that is open. It stays empty when none is
# open, or when its file was deleted (a rebuild or `cargo clean` removes it).
# `is_open` is 1 whenever a Maid process exists.
running=""
is_open=0
pid="$(pgrep -nx maid || true)"
if [[ -n "$pid" ]]; then
  is_open=1
  running="$(readlink -f "/proc/$pid/exe" 2>/dev/null || true)"
  if [[ ! -x "$running" ]]; then
    running=""
  fi
fi

if [[ "$mode" == release ]]; then
  if [[ "$rebuild" == 1 || ! -x "$release" ]]; then
    build_release
    if [[ "$is_open" == 1 ]]; then
      tell "Rebuilt. Close the open Maid window and start Maid again to use the new build."
    fi
  elif release_is_stale; then
    tell "The release build is older than the source. Run maid.sh --rebuild to update it."
  fi
fi

# A named file still opens in the window that is already running.
if [[ "$new_instance" == 0 && $# -gt 0 && -n "$running" ]]; then
  exec "$running" "$@"
fi

# No file, or --new, while Maid is open: start another window.
if [[ "$is_open" == 1 ]]; then
  export MAID_NEW_INSTANCE=1
fi

if [[ "$mode" == release ]]; then
  exec "$release" "$@"
fi

dev_server_up() {
  curl -sf -o /dev/null --connect-timeout 1 "$dev_url"
}

ensure_dev_server() {
  if dev_server_up; then
    return 0
  fi

  cd "$root"
  nohup npm run dev >>"$vite_log" 2>&1 &
  local vite_pid=$!
  disown "$vite_pid" 2>/dev/null || true

  local _
  for _ in $(seq 1 60); do
    if dev_server_up; then
      return 0
    fi
    if ! kill -0 "$vite_pid" 2>/dev/null; then
      echo "Maid: Vite exited before it was ready (see $vite_log)" >&2
      tail -n 20 "$vite_log" >&2 || true
      return 1
    fi
    sleep 0.5
  done

  echo "Maid: Vite failed to start on $dev_url (see $vite_log)" >&2
  tail -n 20 "$vite_log" >&2 || true
  return 1
}

ensure_dev_server
cd "$root"
# beforeDevCommand is a no-op when the server is already up.
exec npm run tauri -- dev -- -- "$@"
