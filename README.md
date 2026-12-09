# Compteur de Twingos — Édition Web Néo-Brutaliste

Application web **sans installation** (compatible tous téléphones iOS/Android & desktop, prête PWA) pour compter les Twingos en duel ou entre amis dans des **salles privées protégées par mot de passe**, avec synchronisation temps réel et barème extensible.

## Architecture (Backend & Frontend strictement séparés)

```text
├── backend/                # API REST + Socket.io + SQLite (Node.js 24)
│   ├── src/
│   │   ├── config/         # Configuration & validation stricte des secrets env
│   │   ├── db/             # SQLite natif (WAL, FK, index, nettoyage auto)
│   │   ├── middleware/     # Helmet, CORS strict, CSRF, rate limiting, auth JWT
│   │   ├── rules/          # Moteur de règles extensible (fixed + 2^x)
│   │   ├── security/       # scrypt (32 MiB), JWT HS256, magic bytes upload
│   │   ├── services/       # Logique métier Auth, CRUD utilisateurs, Rooms & votes
│   │   ├── routes/         # /api/auth, /api/users, /api/rooms, /api/uploads
│   │   └── sockets/        # Passerelle Socket.io authentifiée & mises à jour delta
│   ├── test/               # Tests automatisés sécurité + fonctionnels
│   └── Dockerfile
├── frontend/               # Application Web React 19 + Vite (Style Néo-Brutaliste)
│   ├── public/             # Manifest PWA & icône SVG
│   ├── src/
│   │   ├── api/            # Client HTTP (CSRF + refresh auto) & Socket.io
│   │   ├── components/     # Odometer, CaptureModal, RulesModal, SVG Icons
│   │   ├── context/        # AuthContext
│   │   ├── pages/          # AuthPage, LobbyPage, RoomPage, ProfilePage
│   │   ├── styles/         # Système de design néo-brutaliste (brutalist.css)
│   │   └── utils/          # Compression photo Canvas WebP/JPEG & formatage
│   ├── nginx.conf          # Reverse proxy prod + CSP + Gzip
│   └── Dockerfile
├── docker-compose.yml      # Déploiement production en une commande
└── .env.example
```

## Règles du jeu & Barème extensible

Dans une salle privée, **chaque joueur dispose de son propre compteur individuel** (idéal en duel à 2 ou à plusieurs) plus un odomètre global de la salle.

| Règle par défaut | Calcul | Points |
| --- | --- | --- |
| Twingo classique | Fixe | **+1** |
| Twingo double couleur | Fixe | **+2** |
| Twingo flocage / pub | Fixe | **+2** |
| Twingos qui se suivent (`2^x`) | Exponentiel (`x` de 2 à 8) | **4, 8, 16, 32, 64…** |
| Toit ouvrant / découvrable | Fixe | **+2** |
| Série limitée / Tunée | Fixe | **+3** |
| Twizy (demi-Twingo) | Fixe | **+0,5** |

L'hôte de la salle peut **activer/désactiver chaque règle**, **ajouter des règles personnalisées** à la volée (synchronisées en direct à tous les joueurs) et choisir si la **preuve photo** est obligatoire ou optionnelle. Un système de contestation par vote permet de retirer les points litigieux.

## Sécurité implémentée

- **Mots de passe (utilisateurs & salles privées)** : hachage `scrypt` (`N=32768, r=8, p=1`, ~32 MiB memory-hard, sel aléatoire 16 octets, pepper HMAC optionnel, `timingSafeEqual` + vérification factice anti-énumération).
- **CRUD Utilisateur complet** : inscription, connexion, profil + stats, modification, changement de mot de passe (révocation de toutes les sessions), suppression de compte confirmée par mot de passe.
- **Sessions** : cookies `HttpOnly`, `SameSite=Lax`, `Secure` en prod, access JWT court (15 min) + rotation de refresh token avec détection de réutilisation (révocation de toute la famille).
- **Protection anti-abus** : verrouillage de compte après 6 échecs de connexion, rate limiting différencié HTTP & token-bucket WebSocket, en-têtes `Helmet` + CSP strict, protection CSRF (`X-Requested-With` + `Origin`), CORS liste blanche, validation stricte `Zod` sur chaque entrée.
- **Uploads anti-XSS & anti-IDOR** : validation binaire par *magic bytes* (JPEG/PNG/WebP uniquement, bloque les SVG/HTML déguisés), nommage UUID, photos servies uniquement aux membres authentifiés de la salle propriétaire avec `X-Content-Type-Options: nosniff` et `Content-Security-Policy: default-src 'none'`.

## Lancer en développement (2 terminaux)

Prérequis : **Node.js ≥ 22.13** (recommandé : Node 24).

1. **Backend** :
   ```bash
   cd backend
   npm install
   npm run dev
   ```
2. **Frontend** :
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
   Ouvrir `http://localhost:5173` (ou l'IP locale affichée par Vite depuis un téléphone sur le même Wi-Fi).

## Tests automatisés

```bash
cd backend
npm test
```

## Mise en production sur VPS avec Caddy (HTTPS automatique)

C'est la méthode recommandée : **tout au même endroit** (front, back, BDD SQLite persistante, photos et certificat HTTPS Let's Encrypt automatique).

1. Fais pointer ton nom de domaine (ex. gratuit via `duckdns.org` ou un domaine perso) vers l'IP publique de ton VPS (enregistrement `A`).
2. Connecte-toi en SSH sur ton VPS Ubuntu/Debian, clone le projet et lance le script clé en main :
   ```bash
   git clone <url-de-ton-repo> compteur-twingo
   cd compteur-twingo
   bash deploy/setup-vps.sh
   ```
   Le script installe Docker, configure le pare-feu UFW (`22`, `80`, `443`), te demande ton domaine, **génère automatiquement des secrets cryptographiques forts** (`JWT_SECRET` et `PASSWORD_PEPPER`, 384 bits) dans `.env` (`chmod 600`) et lance [docker-compose.prod.yml](docker-compose.prod.yml) + [Caddyfile](Caddyfile).
3. Pour mettre à jour plus tard après un `git pull` :
   ```bash
   git pull && sudo docker compose -f docker-compose.prod.yml up -d --build
   ```
4. Pour sauvegarder la BDD SQLite + les photos :
   ```bash
   bash deploy/backup.sh
   ```

## Test Docker en local (sans HTTPS)

```bash
docker compose up -d --build
```
L'application est accessible sur `http://localhost:8080` (utilise le fichier `.env` local).
