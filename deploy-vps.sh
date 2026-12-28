#!/usr/bin/env bash
set -Eeuo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Запустите скрипт от root: sudo bash deploy-vps.sh"
  exit 1
fi

PROJECT_SOURCE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="/opt/gruzpotok/app"
DOMAIN="${1:-}"

if [[ -z "$DOMAIN" ]]; then
  read -r -p "Домен сайта (например, freight.example.ru): " DOMAIN
fi
if [[ ! "$DOMAIN" =~ ^([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$ ]]; then
  echo "Укажите домен в формате freight.example.ru. Перед запуском направьте его DNS A-запись на этот VPS."
  exit 1
fi

read -r -p "Email для сертификата HTTPS: " CERT_EMAIL
if [[ ! "$CERT_EMAIL" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]]; then
  echo "Укажите действующий email адрес."
  exit 1
fi
read -r -s -p "Токен Telegram-бота от @BotFather: " BOT_TOKEN
echo
if [[ ! "$BOT_TOKEN" =~ ^[0-9]+:[A-Za-z0-9_-]+$ ]]; then
  echo "Формат токена Telegram не распознан."
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl gnupg nginx certbot python3-certbot-nginx

if ! /usr/bin/node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 13) ? 0 : 1)' 2>/dev/null; then
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  chmod 0644 /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update
  apt-get install -y nodejs
fi

export PATH="/usr/bin:/usr/local/bin:$PATH"
PNPM="$(command -v pnpm || true)"
if [[ -z "$PNPM" || "$("$PNPM" --version 2>/dev/null || true)" != "9.15.4" ]]; then
  /usr/bin/npm install --global --prefix /usr/local pnpm@9.15.4
  PNPM=/usr/local/bin/pnpm
fi

if [[ "$PROJECT_SOURCE" != "$APP_DIR" ]]; then
  install -d -m 0755 "$APP_DIR"
  cp -a "$PROJECT_SOURCE"/{bot,shared,src,public,index.html,package.json,pnpm-lock.yaml,tsconfig.json,vite.config.ts} "$APP_DIR"/
fi
cd "$APP_DIR"
sed -i "s|https://promo-telegram\.clodex\.online/|https://$DOMAIN/|g" index.html
"$PNPM" install --frozen-lockfile --prefer-offline
"$PNPM" run build

if ! BOT_TOKEN="$BOT_TOKEN" /usr/bin/node --input-type=module -e '
  try {
    const response = await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/deleteWebhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ drop_pending_updates: false }),
      signal: AbortSignal.timeout(20000),
    });
    const result = await response.json();
    if (!response.ok || !result.ok) process.exitCode = 1;
  } catch {
    process.exitCode = 1;
  }
  if (process.exitCode) {
    console.error("Не удалось включить получение обновлений бота. Проверьте токен и доступ VPS к api.telegram.org.");
  }
'; then
  echo "Настройка Telegram не завершена. Продолжаем установку сайта. Проверьте токен и доступ к Telegram после установки."
fi
install -d -o root -g root -m 0700 /etc/gruzpotok
install -o root -g root -m 0600 /dev/null /etc/gruzpotok/bot.env
cat > /etc/gruzpotok/bot.env <<EOF
TELEGRAM_BOT_TOKEN=$BOT_TOKEN
TELEGRAM_WEB_APP_URL=https://$DOMAIN/
FREIGHT_DB_PATH=/var/lib/gruzpotok/freight.sqlite
EOF
unset BOT_TOKEN
if ! getent passwd gruzpotok >/dev/null; then
  useradd --system --user-group --no-create-home --home-dir /var/lib/gruzpotok --shell /usr/sbin/nologin gruzpotok
fi

cat > /etc/systemd/system/gruzpotok-bot.service <<EOF
[Unit]
Description=ГрузПоток Telegram bot
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=gruzpotok
WorkingDirectory=$APP_DIR
EnvironmentFile=/etc/gruzpotok/bot.env
ExecStart=/usr/bin/node $APP_DIR/bot/index.mjs
Restart=always
RestartSec=5
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
StateDirectory=gruzpotok
StateDirectoryMode=0750

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/nginx/sites-available/gruzpotok <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name $DOMAIN;
    root $APP_DIR/dist;
    index index.html;
    client_max_body_size 2m;

    location = /index.html {
        add_header Cache-Control "no-cache";
    }
    location ~ ^/(assets|images|uploads)/ {
        try_files \$uri =404;
    }
    location / {
        try_files \$uri \$uri/ /index.html;
    }
}
EOF
ln -sfn /etc/nginx/sites-available/gruzpotok /etc/nginx/sites-enabled/gruzpotok
nginx -t
systemctl enable --now nginx
systemctl reload nginx
certbot --nginx --non-interactive --agree-tos --redirect --email "$CERT_EMAIL" -d "$DOMAIN"

systemctl daemon-reload
systemctl enable gruzpotok-bot
if ! systemctl restart gruzpotok-bot; then
  echo "Не удалось запустить Telegram-бота. Проверьте журнал службы. Сайт настроен отдельно."
fi

echo
echo "Сайт доступен: https://$DOMAIN/"
echo "Статус бота: systemctl status gruzpotok-bot"
echo "Журнал бота: journalctl -u gruzpotok-bot -f"
echo "Для обновления распакуйте новый JSON и снова запустите deploy-vps.sh. Данные бота хранятся в /var/lib/gruzpotok."
