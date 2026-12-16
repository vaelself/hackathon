#!/usr/bin/env bash
# Обновление на сервере до последней версии ветки: код, образ, перезапуск. База в томе не меняется.
set -euo pipefail
main() {
  DIR=${DIR:-/opt/pole55}
  BRANCH=${BRANCH:-main}
  cd "$DIR"
  git fetch --depth 1 origin "$BRANCH"
  git reset --hard "origin/$BRANCH"
  docker compose up -d --build
  docker image prune -f >/dev/null
  docker compose ps
}

main "$@"
