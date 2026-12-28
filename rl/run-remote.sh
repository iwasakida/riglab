#!/usr/bin/env bash
set -euo pipefail

# Remote runner for offloading RIGLAB Phase 1 / Phase 2 RL workloads to MacBook Air.
# Override host if needed: REMOTE_HOST=daiki@192.168.1.xx ./rl/run-remote.sh search --preset single
REMOTE_HOST="${REMOTE_HOST:-daiki@daikinoMacBook-Air-2.local}"
REMOTE_DIR="${REMOTE_DIR:-~/claw-machine}"
LOCAL_DIR="$(cd "$(dirname "$0")/.." && pwd)"

sync_up() {
  echo "[sync -> ${REMOTE_HOST}:${REMOTE_DIR}]"
  ssh -o ConnectTimeout=8 "${REMOTE_HOST}" "mkdir -p ${REMOTE_DIR}"
  rsync -az --delete \
    --exclude 'node_modules/' \
    --exclude 'dist/' \
    --exclude 'rl/.venv/' \
    --exclude 'rl/models/' \
    --exclude 'rl/results/' \
    --exclude 'rl/replays/' \
    --exclude '.git/' \
    "${LOCAL_DIR}/" "${REMOTE_HOST}:${REMOTE_DIR}/"
}

sync_down() {
  local subdir="$1"
  mkdir -p "${LOCAL_DIR}/${subdir}"
  echo "[sync <- ${REMOTE_HOST}:${REMOTE_DIR}/${subdir}]"
  rsync -az "${REMOTE_HOST}:${REMOTE_DIR}/${subdir}/" "${LOCAL_DIR}/${subdir}/" 2>/dev/null || true
}

usage() {
  cat <<EOF
Usage:
  $0 status
  $0 setup
  $0 search [search-timing.js args...]   (e.g. --preset single --workers 4)
  $0 train  [train_ppo.py args...]       (e.g. --preset single --timesteps 60000 --n-envs 4)
  $0 train-universal [args...]           (e.g. --presets diverse --episodes 12000 --n-envs 6)
  $0 analyze [analyze_policy.py args...] (e.g. --model rl/models/ppo_single.zip --preset single)

Environment overrides:
  REMOTE_HOST=daiki@192.168.1.xx   (default: ${REMOTE_HOST})
  REMOTE_DIR=~/claw-machine        (default: ${REMOTE_DIR})
EOF
  exit 1
}

CMD="${1:-}"
shift || true

case "${CMD}" in
  status)
    ssh -o ConnectTimeout=8 "${REMOTE_HOST}" \
      'echo "Host: $(hostname)"; echo "CPU: $(sysctl -n machdep.cpu.brand_string) ($(sysctl -n hw.ncpu) cores)"; uptime'
    ;;

  setup)
    sync_up
    ssh -t "${REMOTE_HOST}" "bash -lc '
      set -e
      cd ${REMOTE_DIR}
      npm ci
      if command -v uv >/dev/null 2>&1; then
        uv venv rl/.venv --python 3.11
        uv pip install --python rl/.venv/bin/python -r rl/requirements.txt
      else
        python3 -m venv rl/.venv
        rl/.venv/bin/pip install --upgrade pip
        rl/.venv/bin/pip install -r rl/requirements.txt
      fi
      echo \"Setup complete on \$(hostname)!\"
    '"
    ;;

  search)
    sync_up
    ARGS="$(printf '%q ' "$@")"
    ssh -t "${REMOTE_HOST}" "bash -lc 'cd ${REMOTE_DIR} && node rl/search-timing.js ${ARGS}'"
    sync_down "rl/results"
    ;;

  train)
    sync_up
    ARGS="$(printf '%q ' "$@")"
    ssh -t "${REMOTE_HOST}" "bash -lc 'cd ${REMOTE_DIR} && rl/.venv/bin/python rl/train_ppo.py ${ARGS}'"
    sync_down "rl/models"
    ;;

  train-universal)
    sync_up
    ARGS="$(printf '%q ' "$@")"
    ssh -t -o ServerAliveInterval=30 -o ServerAliveCountMax=4 "${REMOTE_HOST}" "bash -lc 'cd ${REMOTE_DIR} && caffeinate -is rl/.venv/bin/python rl/train_universal.py ${ARGS}'"
    sync_down "rl/models"
    sync_down "rl/replays"
    ;;

  analyze)
    sync_up
    ARGS="$(printf '%q ' "$@")"
    ssh -t "${REMOTE_HOST}" "bash -lc 'cd ${REMOTE_DIR} && rl/.venv/bin/python rl/analyze_policy.py ${ARGS}'"
    sync_down "rl/replays"
    ;;

  *)
    usage
    ;;
esac
