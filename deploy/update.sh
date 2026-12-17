#!/usr/bin/env bash
# Обновляет код на сервере до последней версии ветки, пересобирает образ и перезапускает сервис. База в томе не меняется.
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
