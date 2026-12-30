#!/usr/bin/env bash
# One-time setup: the Vultr server pulls code only from GitHub, and GitHub
# Actions deploys to it after the compile/test job passes.
# Run from your computer:  vultr/setup-git-deploy.sh [SERVER_IP]
# The site address defaults to https://webprojecthosting.com. For another address
# that points at the server:
#   SITE_URL=https://game.example.com vultr/setup-git-deploy.sh SERVER_IP
#
# What it does:
#   - creates ~/.ssh/almighty_actions (if missing): its .pub goes to the server,
#     its private key becomes the GitHub secret VULTR_SSH_KEY
#   - on the server (SSH as root with ~/.ssh/vultr_debian):
#       * clones https://github.com/samsrose/almightygoat.git into /srv/almighty-game
#         (or converts the old push-deploy checkout), keeping .env
#       * installs /usr/local/bin/almighty-deploy (root-owned copy of
#         vultr/deploy-on-server.sh)
#       * adds the Actions public key to deploy's authorized_keys with a forced
#         command, so that key can only run the deploy script
#       * removes the old push-to-deploy bare repo
#       * creates or updates /srv/almighty-game/.env (APP_ORIGIN, VITE_SITE_URL;
#         adds DISCORD_BOT_TOKEN / DISCORD_PUBLIC_KEY when they are new and set locally)
#       * writes /etc/caddy/Caddyfile and reloads Caddy
#   - on your computer: removes the old `vultr` push remote
# Safe to run again. Run vultr/setup-debian-docker.sh on the server first.
set -euo pipefail

HOST="${1:-95.179.178.176}"
KEY="${SSH_KEY:-$HOME/.ssh/vultr_debian}"
ACTIONS_KEY="${ACTIONS_KEY:-$HOME/.ssh/almighty_actions}"
SITE="${SITE_URL:-https://webprojecthosting.com}"
APP_DIR="/srv/almighty-game"
BARE_DIR="/srv/git/almighty-game.git"
DEPLOY_CMD="/usr/local/bin/almighty-deploy"
REPO_URL="https://github.com/samsrose/almightygoat.git"
REPO_SLUG="samsrose/almightygoat"
REMOTE_NAME="vultr"  # old local push remote, removed below
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$HERE")"
SSH=(ssh -i "$KEY" -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15)

case "$SITE" in
  https://*) ;;
  *) echo "SITE_URL must start with https:// (the app refuses writes from plain http on a public host)" >&2; exit 1 ;;
esac
SITE="${SITE%/}"
SITE_HOST="${SITE#https://}"
SITE_HOST="${SITE_HOST%%/*}"

if [[ "$SITE_HOST" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  # Public IP: Let's Encrypt gives a short-lived certificate (needs the shortlived profile).
  CADDY_SITE="https://$SITE_HOST {
	tls {
		issuer acme {
			profile shortlived
		}
	}
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000
}"
else
  # Domain name: Caddy gets a normal Let's Encrypt certificate automatically.
  CADDY_SITE="$SITE_HOST {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000
}"
fi

# SSH key that GitHub Actions uses to trigger the deploy on the server.
if [ ! -f "$ACTIONS_KEY" ]; then
  ssh-keygen -t ed25519 -a 100 -N "" -C "github-actions-deploy" -f "$ACTIONS_KEY" -q
  chmod 600 "$ACTIONS_KEY"
  chmod 644 "$ACTIONS_KEY.pub"
  echo "==> Created SSH key for GitHub Actions: $ACTIONS_KEY"
fi
ACTIONS_PUB="$(cat "$ACTIONS_KEY.pub")"

# Build the server .env from the local .env (only the variables the server needs).
if [ ! -f "$ROOT_DIR/.env" ]; then
  echo "Missing $ROOT_DIR/.env. Copy .env.example to .env first." >&2
  exit 1
fi

# Read one value from the local .env without executing the file.
env_file_value() {
  sed -n "s/^$1=//p" "$ROOT_DIR/.env" | tail -n 1 | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}
DISCORD_BOT_TOKEN_VALUE="$(env_file_value DISCORD_BOT_TOKEN)"
DISCORD_PUBLIC_KEY_VALUE="$(env_file_value DISCORD_PUBLIC_KEY)"

ENV_CONTENT="$(
  set -a
  # shellcheck disable=SC1091
  . "$ROOT_DIR/.env"
  set +a
  echo "APP_ORIGIN=$SITE"
  echo "VITE_SITE_URL=$SITE/"
  echo "VITE_GAME_ID=${VITE_GAME_ID:-minicraft-skyward}"
  echo "VITE_GAME_VERSION=${VITE_GAME_VERSION:-1.0.0}"
  echo "VITE_DISCORD_CLIENT_ID=${VITE_DISCORD_CLIENT_ID:-}"
  echo "DISCORD_CLIENT_ID=${VITE_DISCORD_CLIENT_ID:-}"
  echo "DISCORD_CLIENT_SECRET=${DISCORD_CLIENT_SECRET:-}"
  echo "DISCORD_BOT_TOKEN=${DISCORD_BOT_TOKEN_VALUE}"
  echo "DISCORD_PUBLIC_KEY=${DISCORD_PUBLIC_KEY_VALUE}"
)"
ENV_B64="$(printf '%s\n' "$ENV_CONTENT" | base64 | tr -d '\n')"
BOT_TOKEN_B64="$(printf '%s' "$DISCORD_BOT_TOKEN_VALUE" | base64 | tr -d '\n')"
PUBLIC_KEY_B64="$(printf '%s' "$DISCORD_PUBLIC_KEY_VALUE" | base64 | tr -d '\n')"
DEPLOY_B64="$(base64 < "$HERE/deploy-on-server.sh" | tr -d '\n')"
CADDY_B64="$(printf '%s\n' "$CADDY_SITE" | base64 | tr -d '\n')"

echo "==> Setting up GitHub deploy on $HOST ($SITE)"
"${SSH[@]}" "root@$HOST" "bash -s" <<REMOTE
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
command -v git >/dev/null || { apt-get update -y >/dev/null && apt-get install -y git >/dev/null; }
command -v curl >/dev/null || { apt-get update -y >/dev/null && apt-get install -y curl >/dev/null; }
command -v docker >/dev/null || { echo "Docker is not installed. Run vultr/setup-debian-docker.sh on the server first."; exit 1; }
command -v caddy >/dev/null || { echo "Caddy is not installed. Run vultr/setup-debian-docker.sh on the server first."; exit 1; }
id deploy >/dev/null
install -d -o deploy -g deploy -m 755 /srv

# 1. Checkout: a clone of the GitHub repo (converts the old push-deploy checkout).
if [ ! -d "$APP_DIR/.git" ]; then
  ENV_BACKUP=""
  if [ -f "$APP_DIR/.env" ]; then
    ENV_BACKUP="\$(mktemp)"
    cp -p "$APP_DIR/.env" "\$ENV_BACKUP"
  fi
  rm -rf "$APP_DIR"
  install -d -o deploy -g deploy -m 755 "$APP_DIR"
  if ! runuser -u deploy -- git clone --quiet --branch main --single-branch "$REPO_URL" "$APP_DIR"; then
    echo "ERROR: could not clone $REPO_URL. Is the repository public?" >&2
    exit 1
  fi
  if [ -n "\$ENV_BACKUP" ]; then
    mv "\$ENV_BACKUP" "$APP_DIR/.env"
    chown deploy:deploy "$APP_DIR/.env"
    chmod 600 "$APP_DIR/.env"
  fi
  echo "    cloned $REPO_URL into $APP_DIR"
else
  chown -R deploy:deploy "$APP_DIR/.git"
  runuser -u deploy -- git -C "$APP_DIR" remote set-url origin "$REPO_URL"
  echo "    $APP_DIR is already a clone of $REPO_URL"
fi

# 2. Deploy script as a root-owned command (the deploy user cannot change it).
echo '$DEPLOY_B64' | base64 -d > "$DEPLOY_CMD"
chown root:root "$DEPLOY_CMD"
chmod 755 "$DEPLOY_CMD"

# 3. Restricted SSH key for GitHub Actions: forced command, no shell, no forwarding.
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
AK=/home/deploy/.ssh/authorized_keys
touch "\$AK"
grep -v 'github-actions-deploy\$' "\$AK" > "\$AK.tmp" || true
printf 'command="%s",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty %s\n' "$DEPLOY_CMD" '$ACTIONS_PUB' >> "\$AK.tmp"
mv "\$AK.tmp" "\$AK"
chown deploy:deploy "\$AK"
chmod 600 "\$AK"

# 4. Server .env: create it, or keep it and only update the two site lines.
ENV_CHANGED=0
if [ ! -f "$APP_DIR/.env" ]; then
  echo '$ENV_B64' | base64 -d > "$APP_DIR/.env"
  chown deploy:deploy "$APP_DIR/.env"
  chmod 600 "$APP_DIR/.env"
  ENV_CHANGED=1
  echo "    wrote $APP_DIR/.env"
else
  BEFORE="\$(sha256sum "$APP_DIR/.env" | cut -d' ' -f1)"
  sed -i -E "s|^APP_ORIGIN=.*|APP_ORIGIN=$SITE|; s|^VITE_SITE_URL=.*|VITE_SITE_URL=$SITE/|" "$APP_DIR/.env"
  grep -q '^APP_ORIGIN=' "$APP_DIR/.env" || echo "APP_ORIGIN=$SITE" >> "$APP_DIR/.env"
  grep -q '^VITE_SITE_URL=' "$APP_DIR/.env" || echo "VITE_SITE_URL=$SITE/" >> "$APP_DIR/.env"
  # Fill the Discord launch values from the local .env when the server value is
  # missing or empty. A non-empty value already on the server is kept.
  add_env_once() {
    key="\$1"
    b64="\$2"
    [ -n "\$b64" ] || return 0
    current="\$(grep -m 1 "^\$key=" "$APP_DIR/.env" | cut -d= -f2- || true)"
    [ -n "\$current" ] && return 0
    value="\$(printf '%s' "\$b64" | base64 -d)"
    [ -n "\$value" ] || return 0
    if grep -q "^\$key=" "$APP_DIR/.env"; then
      grep -v "^\$key=" "$APP_DIR/.env" > "$APP_DIR/.env.tmp" || true
      printf '%s=%s\n' "\$key" "\$value" >> "$APP_DIR/.env.tmp"
      mv "$APP_DIR/.env.tmp" "$APP_DIR/.env"
    else
      printf '%s=%s\n' "\$key" "\$value" >> "$APP_DIR/.env"
    fi
    echo "    set \$key in $APP_DIR/.env"
  }
  add_env_once DISCORD_BOT_TOKEN '$BOT_TOKEN_B64'
  add_env_once DISCORD_PUBLIC_KEY '$PUBLIC_KEY_B64'
  chown deploy:deploy "$APP_DIR/.env"
  chmod 600 "$APP_DIR/.env"
  AFTER="\$(sha256sum "$APP_DIR/.env" | cut -d' ' -f1)"
  if [ "\$BEFORE" != "\$AFTER" ]; then
    ENV_CHANGED=1
    echo "    updated $APP_DIR/.env"
  else
    echo "    $APP_DIR/.env unchanged"
  fi
fi

# 5. Remove the old push-to-deploy repo: the server only pulls from GitHub now.
if [ -d "$BARE_DIR" ]; then
  rm -rf "$BARE_DIR"
  echo "    removed old push-to-deploy repo $BARE_DIR"
fi
rmdir /srv/git 2>/dev/null || true

# 6. Caddy reverse proxy
echo '$CADDY_B64' | base64 -d > /etc/caddy/Caddyfile
caddy fmt --overwrite /etc/caddy/Caddyfile >/dev/null
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1
systemctl enable --quiet caddy 2>/dev/null || true
systemctl reload caddy 2>/dev/null || systemctl restart caddy

# A site change alters runtime env and the client bundle, so rebuild if already deployed.
if [ "\$ENV_CHANGED" = 1 ] && [ -f "$APP_DIR/compose.yaml" ]; then
  echo "    rebuilding the app with the new environment"
  runuser -u deploy -- bash -c "cd '$APP_DIR' && docker compose up -d --build --remove-orphans"
fi
echo "    caddy serves $SITE_HOST -> 127.0.0.1:3000"
REMOTE

cd "$ROOT_DIR"
if [ -d .git ]; then
  if git remote get-url "$REMOTE_NAME" >/dev/null 2>&1; then
    git remote remove "$REMOTE_NAME"
    echo "==> Removed git remote '$REMOTE_NAME' (pushes no longer deploy)"
  fi
  git config --unset core.sshCommand 2>/dev/null || true
fi

echo
echo "Next steps (one time):"
echo "  1. Add the Actions key as a repository secret:"
echo "       gh auth login"
echo "       gh secret set VULTR_SSH_KEY -R $REPO_SLUG < $ACTIONS_KEY"
echo "     or on GitHub: Settings > Secrets and variables > Actions > New repository secret"
echo "     Name: VULTR_SSH_KEY   Value: the full contents of $ACTIONS_KEY"
echo "  2. Push the workflow to GitHub:   git push origin main"
echo
echo "After that, every push to main compiles on GitHub Actions and then deploys to the server."
echo "Manual deploy (without CI):  ssh vultr-docker almighty-deploy"
