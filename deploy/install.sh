#!/usr/bin/env bash
set -euo pipefail
umask 077
base=/srv/gtt-merchant-test
release=$(cd "$(dirname "$0")/../.." && pwd)
state=/var/lib/gtt-qa-wallet
user=gtt_qa_wallet
pg=/www/server/pgsql/bin/psql
node=/usr/local/lib/gtt-merchant-test/node
nginx=/www/server/nginx/sbin/nginx
vhost=/www/server/panel/vhost/nginx/gtt-merchant-test.conf
test "$(id -u)" -eq 0
test -f "$base/.gtt-merchant-test"
[[ "$release" == "$base"/wallet-releases/* ]]
nodebin=$(dirname "$(readlink -f "$node")")
test -x "$nodebin/npm"
grep -Fq 'server_name merchant-test.gttgames.com;' "$vhost"
test -x "$node"
master=$(cat /www/server/nginx/logs/nginx.pid)
test "$(readlink -f "/proc/$master/exe")" = "$nginx"
exec 9>/run/lock/gtt-qa-wallet.lock
flock -n 9
dbadmin(){ runuser -u postgres -- "$pg" -X -q -v ON_ERROR_STOP=1 -h /tmp -d postgres "$@"; }
if [[ ! -e "$state/.managed" ]]; then
  test ! -e "$state"; ! id "$user" >/dev/null 2>&1 || exit 1
  test ! -e /etc/systemd/system/gtt-qa-wallet.service
  test "$(dbadmin -Atc "select exists(select from pg_roles where rolname='gtt_qa_wallet') or exists(select from pg_database where datname='gtt_qa_wallet')")" = f
  test -z "$(ss -Hlt 'sport = :18123')"
  install -d -m 0755 "$state"; touch "$state/.managed"
fi
if ! id "$user" >/dev/null 2>&1; then useradd --system --user-group --no-create-home --home-dir "$state" --shell /usr/sbin/nologin "$user"; fi
install -d -o "$user" -g "$user" -m 0700 "$state/data"
install -d -o root -g "$user" -m 0750 "$state/config"
if [[ ! -s "$state/config/pg.json" ]]; then
  pw=$(openssl rand -hex 32)
  test "$(dbadmin -Atc "select exists(select from pg_roles where rolname='gtt_qa_wallet')")" = f
  printf '{"isolated":true,"connection":{"host":"127.0.0.1","port":%s,"database":"gtt_qa_wallet","user":"gtt_qa_wallet","password":"%s"}}\n' "$(dbadmin -Atc 'show port')" "$pw" > "$state/config/pg.json.tmp"
  printf "CREATE ROLE gtt_qa_wallet LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '%s';\n" "$pw" | dbadmin
  mv "$state/config/pg.json.tmp" "$state/config/pg.json"
fi
if [[ $(dbadmin -Atc "select exists(select from pg_database where datname='gtt_qa_wallet')") = f ]]; then dbadmin -c 'CREATE DATABASE gtt_qa_wallet OWNER gtt_qa_wallet'; fi
"$node" "$release/merchant-Test/deploy/provision.mjs" /var/lib/gtt-merchant-test/config/merchant-login.json "$state/config/profile.new"
mv "$state/config/profile.new" "$state/config/profile.json"
chgrp "$user" "$state/config/"*.json; chmod 0640 "$state/config/"*.json
# 按独立仓库的锁文件安装生产依赖。
(cd "$release/merchant-Test" && PATH="$nodebin:$PATH" "$nodebin/npm" ci --omit=dev --ignore-scripts --no-audit --no-fund)
chmod -R a+rX "$release"
unit=/etc/systemd/system/gtt-qa-wallet.service
previous_unit=$(mktemp "$state/unit-before-XXXXXXXX")
if [[ -s "$unit" ]]; then cp -p "$unit" "$previous_unit"; fi
cat > "$unit" <<UNIT
[Unit]
Description=GTT shared test merchant wallet
After=network-online.target
[Service]
User=$user
Group=$user
WorkingDirectory=$release/merchant-Test
ExecStart=$node $release/merchant-Test/shared-wallet.mjs
Environment=MERCHANT_TEST_WALLET_PROFILE=$state/config/profile.json
Environment=MERCHANT_TEST_PG_SOURCE=$state/config/pg.json
Environment=MERCHANT_TEST_WALLET_DATA=$state/data
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
PrivateTmp=true
ReadWritePaths=$state/data
UMask=0077
[Install]
WantedBy=multi-user.target
UNIT
chmod 0644 "$unit"; systemctl daemon-reload; systemctl enable gtt-qa-wallet >/dev/null; systemctl restart gtt-qa-wallet
for i in {1..25}; do curl -fsS http://127.0.0.1:18123/test-wallet/health >/dev/null 2>&1 && break; sleep 1; done
if ! curl -fsS http://127.0.0.1:18123/test-wallet/health; then
  if [[ -s "$previous_unit" ]]; then cp -p "$previous_unit" "$unit"; systemctl daemon-reload; systemctl restart gtt-qa-wallet; fi
  exit 1
fi
snippet=/usr/local/lib/gtt-merchant-test/qa-wallet.nginx
test ! -e "$snippet" || grep -q '^# gtt-qa-wallet$' "$snippet"
cat > "$snippet" <<'NGINX'
# gtt-qa-wallet
location ^~ /test-wallet/ {
  proxy_set_header Host merchant-test.gttgames.com;
  proxy_pass http://127.0.0.1:18123;
}
location ^~ /wallet/v1/ {
  proxy_set_header Host merchant-test.gttgames.com;
  proxy_pass http://127.0.0.1:18123;
}
NGINX
chmod 0644 "$snippet"
if ! grep -Fq "include $snippet;" "$vhost"; then
  test "$(grep -Fc 'server_name merchant-test.gttgames.com;' "$vhost")" = 1
  backup=$(mktemp "$state/vhost-before-XXXXXXXX"); cp -p "$vhost" "$backup"
  sed -i "\|server_name merchant-test.gttgames.com;|a\  include $snippet;" "$vhost"
  if ! "$nginx" -t; then cp -p "$backup" "$vhost"; exit 1; fi
  kill -HUP "$master"
fi
curl -fsS --retry 4 --retry-delay 2 --retry-all-errors https://merchant-test.gttgames.com/test-wallet/health | grep -F 'gtt-shared-test-wallet'
