#!/usr/bin/env bash
# Установка «Поле 55» на чистый сервер Ubuntu 22.04 или 24.04. Запуск от root:
#   curl -fsSL https://raw.githubusercontent.com/vaelself/hackathon/main/deploy/install.sh | sudo DOMAIN=pole55.example.ru bash
# Без домена (DOMAIN не задан) сервис будет доступен по IP-адресу сервера без HTTPS.
set -euo pipefail
# Весь сценарий обёрнут в функцию. При запуске через «curl … | bash» bash читает его целиком до начала работы,
# и команды, которые читают стандартный ввод, не съедают его остаток.
main() {
  REPO=${REPO:-https://github.com/vaelself/hackathon.git}
  BRANCH=${BRANCH:-main}
  DIR=${DIR:-/opt/pole55}
  DOMAIN=${DOMAIN:-:80}

  if [ "$(id -u)" != 0 ]; then echo "Запустите от root: sudo bash install.sh"; exit 1; fi

  echo "== Docker и git"
  if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
    apt-get update -q
    apt-get install -y -q ca-certificates curl git openssl
    apt-get install -y -q docker.io docker-compose-v2 || curl -fsSL https://get.docker.com | sh
  fi
  command -v git >/dev/null 2>&1 || { apt-get update -q; apt-get install -y -q git; }
  systemctl enable --now docker >/dev/null 2>&1 || true

  echo "== Код проекта в $DIR"
  if [ -d "$DIR/.git" ]; then
    git -C "$DIR" fetch --depth 1 origin "$BRANCH"
    git -C "$DIR" reset --hard "origin/$BRANCH"
  else
    git clone --depth 1 --branch "$BRANCH" "$REPO" "$DIR"
  fi
  cd "$DIR"

  if [ ! -f .env ]; then
    KEY=${POLE55_KEY:-$(openssl rand -hex 12)}
    printf 'DOMAIN=%s\nPOLE55_KEY=%s\n' "$DOMAIN" "$KEY" > .env
    chmod 600 .env
  fi

  # Статус читается целиком, без конвейера. При pipefail «ufw status | grep -q» может вернуть ошибку
  # даже при совпадении, и порты остались бы закрытыми.
  if command -v ufw >/dev/null 2>&1; then
    firewall=$(ufw status 2>/dev/null || true)
    case "$firewall" in
      *"Status: active"*) ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; echo "В брандмауэре открыты порты 80 и 443" ;;
    esac
  fi

  echo "== Сборка и запуск"
  docker compose up -d --build

  set -a; . ./.env; set +a
  if [ "$DOMAIN" = ":80" ]; then
    ADDRESS="http://$(curl -fsS -4 --max-time 5 https://ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}')"
    CHECK="http://127.0.0.1/api/health"
    RESOLVE=""
  else
    ADDRESS="https://$DOMAIN"
    CHECK="https://$DOMAIN/api/health"
    RESOLVE="$DOMAIN:443:127.0.0.1"
  fi
  echo
  echo "Ссылки:"
  echo "  Для всех (песочница в браузере):  $ADDRESS/"
  echo "  Для жюри (общая база):            $ADDRESS/?key=$POLE55_KEY#service"
  echo "  Маршруты API:                     $ADDRESS/api"
  echo "  Запрос к базе:                    cd $DIR && docker compose exec app node server/sql.js"

  # Проверка идёт снаружи контейнера через Caddy, чтобы проверить весь путь запроса, а не только сервис.
  echo
  echo "== Проверка"
  ok=0
  for attempt in $(seq 1 45); do
    if curl -fsS --max-time 3 ${RESOLVE:+--resolve "$RESOLVE"} "$CHECK" </dev/null >/tmp/pole55-health 2>/dev/null; then
      ok=1; break
    fi
    sleep 2
  done
  if [ "$ok" = 1 ]; then
    echo "Сервис отвечает: $(cat /tmp/pole55-health)"
  else
    echo "Сервис пока не отвечает. Состояние и журнал:"
    docker compose ps </dev/null || true
    docker compose logs --tail=40 app caddy </dev/null || true
  fi
}

main "$@"
