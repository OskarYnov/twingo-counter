#!/usr/bin/env bash
set -euo pipefail

# Script de déploiement clé en main pour VPS Ubuntu/Debian (Docker + Caddy HTTPS auto)
# Usage : bash deploy/setup-vps.sh

echo "=============================================="
echo "  COMPTEUR DE TWINGOS — Installation VPS"
echo "=============================================="

# 1. Installation de Docker si absent
if ! command -v docker >/dev/null 2>&1; then
  echo "[1/5] Installation de Docker..."
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER" || true
else
  echo "[1/5] Docker déjà installé."
fi

# 2. Pare-feu UFW minimal (SSH + HTTP + HTTPS uniquement)
if command -v ufw >/dev/null 2>&1; then
  echo "[2/5] Configuration du pare-feu UFW (22, 80, 443)..."
  sudo ufw allow 22/tcp >/dev/null
  sudo ufw allow 80/tcp >/dev/null
  sudo ufw allow 443/tcp >/dev/null
  sudo ufw allow 443/udp >/dev/null
  sudo ufw --force enable >/dev/null
else
  echo "[2/5] UFW non présent (pense à ouvrir les ports 80 et 443 chez ton hébergeur)."
fi

# 3. Demande le nom de domaine (ex: twingo.duckdns.org ou twingo.mondomaine.fr)
echo ""
read -rp "[3/5] Entre ton nom de domaine (ex: twingo.duckdns.org) : " DOMAIN
DOMAIN=$(echo "$DOMAIN" | tr -d '[:space:]' | sed 's#^https\?://##; s#/.*$##')
if [ -z "$DOMAIN" ]; then
  echo "Erreur : nom de domaine requis pour le certificat HTTPS automatique Caddy."
  exit 1
fi

# 4. Génération automatique de secrets cryptographiques forts (CSPRNG 384 bits)
if [ -f .env ]; then
  echo "[4/5] Un fichier .env existe déjà — conservé (mets à jour DOMAIN si besoin)."
else
  echo "[4/5] Génération automatique des secrets cryptographiques dans .env..."
  JWT_SECRET=$(openssl rand -hex 48)
  PASSWORD_PEPPER=$(openssl rand -hex 48)

  cat > .env <<EOF
DOMAIN=${DOMAIN}
JWT_SECRET=${JWT_SECRET}
PASSWORD_PEPPER=${PASSWORD_PEPPER}
CORS_ORIGINS=https://${DOMAIN}
COOKIE_SECURE=true
COOKIE_SAME_SITE=lax
EOF
  chmod 600 .env
  echo "  -> .env créé et protégé (chmod 600)."
fi

# 5. Build et démarrage de la stack complète (Caddy HTTPS + Frontend + Backend SQLite)
echo "[5/5] Démarrage de Compteur de Twingos avec HTTPS automatique..."
sudo docker compose -f docker-compose.prod.yml up -d --build

echo ""
echo "=============================================="
echo "  DÉPLOIEMENT TERMINÉ !"
echo "  URL : https://${DOMAIN}"
echo "  BDD SQLite & photos stockées dans les volumes Docker persistants."
echo "=============================================="
