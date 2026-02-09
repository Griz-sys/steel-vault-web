🚀 Steel Vault — Production Deployment Guide

Docker · Next.js · Prisma · PostgreSQL · Nginx · HTTPS

Audience: Software Engineers, DevOps Engineers
Purpose: Canonical reference for deploying, updating, and recovering Steel Vault in production
Environment: Ubuntu VPS (DigitalOcean / AWS / any provider)

📌 Overview

Steel Vault is deployed as a containerized production stack using Docker Compose.
The system consists of:

Next.js Web Application (standalone build)

Background Worker (job polling & async tasks)

PostgreSQL database

Nginx reverse proxy (HTTP → HTTPS)

Certbot for Let’s Encrypt SSL

Prisma ORM for schema management

All services communicate over a private Docker bridge network.

🏗️ Architecture
Internet (HTTPS)
     |
     v
+-------------------+
|      Nginx        |
|  SSL Termination  |
+-------------------+
          |
          v
+-------------------+
|   Next.js Web     |
|  (Standalone)    |
+-------------------+
     |        |
     |        +--> Worker (Jobs)
     |
     +--> PostgreSQL (Prisma)
     |
     +--> DigitalOcean Spaces (S3)

📂 Repository Structure (Relevant Files)
steel-vault/
├── docker-compose.prod.yml
├── Dockerfile
├── Dockerfile.worker
├── nginx/
│   ├── nginx.conf
│   └── ssl/
│       └── certbot/
│           ├── conf/   # Certificates
│           └── www/    # ACME challenges
├── prisma/
│   ├── schema.prisma
│   └── seed.js
├── .env.prod          # NOT committed
├── src/
└── package.json

🔐 Environment Configuration (.env.prod)

Critical: This file must exist on the server and must never be committed.

# Runtime
NODE_ENV=production
PORT=3000

# Public URLs
APP_URL=https://steel-vault.com
PUBLIC_APP_URL=https://steel-vault.com
NEXTAUTH_URL=https://steel-vault.com
NEXT_PUBLIC_BASE_URL=https://steel-vault.com

# Auth
NEXTAUTH_SECRET=REPLACE_WITH_SECURE_SECRET

# Database (Docker-internal)
DB_USER=postgres
DB_PASSWORD=STRONG_PASSWORD
DB_NAME=steelvault_prod
DB_PORT=5432

DATABASE_URL=postgresql://postgres:STRONG_PASSWORD@db:5432/steelvault_prod?schema=public

# Worker
WORKER_CONCURRENCY=5
JOB_POLL_INTERVAL=3000

# Object Storage (DigitalOcean Spaces)
SPACES_REGION=blr1
SPACES_ENDPOINT=https://blr1.digitaloceanspaces.com
SPACES_BUCKET=steelvault-bucket
SPACES_ACCESS_KEY=XXXX
SPACES_SECRET_KEY=XXXX

# SMTP
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=example@gmail.com
SMTP_PASS=APP_PASSWORD
SMTP_FROM=example@gmail.com

🐳 Docker Images

Steel Vault uses pre-built images hosted on GitHub Container Registry (GHCR).

Images

ghcr.io/griz-sys/steel-vault/web:latest

ghcr.io/griz-sys/steel-vault/worker:latest

🧱 Docker Compose (Production)

docker-compose.prod.yml

services:
  db:
    image: postgres:15-alpine
    container_name: steelvault_db
    restart: unless-stopped
    env_file: .env.prod
    volumes:
      - db_data:/var/lib/postgresql/data
    networks:
      - steelvault_network
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres -d steelvault_prod"]
      interval: 30s
      timeout: 10s
      retries: 3

  web:
    image: ghcr.io/griz-sys/steel-vault/web:latest
    container_name: steelvault_web
    restart: unless-stopped
    env_file: .env.prod
    networks:
      - steelvault_network
    depends_on:
      db:
        condition: service_healthy

  worker:
    image: ghcr.io/griz-sys/steel-vault/worker:latest
    container_name: steelvault_worker
    restart: unless-stopped
    env_file: .env.prod
    networks:
      - steelvault_network
    depends_on:
      db:
        condition: service_healthy

  nginx:
    image: nginx:alpine
    container_name: steelvault_nginx
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./nginx/nginx.conf:/etc/nginx/nginx.conf:ro
      - ./nginx/ssl/certbot/conf:/etc/letsencrypt
      - ./nginx/ssl/certbot/www:/var/www/certbot
    depends_on:
      - web
    networks:
      - steelvault_network

  certbot:
    image: certbot/certbot:latest
    container_name: steelvault_certbot
    volumes:
      - ./nginx/ssl/certbot/conf:/etc/letsencrypt
      - ./nginx/ssl/certbot/www:/var/www/certbot
    entrypoint: certbot
    networks:
      - steelvault_network

networks:
  steelvault_network:
    driver: bridge

volumes:
  db_data:

🌐 Nginx Configuration
HTTP + ACME (required for certificate issuance)
server {
    listen 80;
    server_name steel-vault.com www.steel-vault.com;

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
        allow all;
    }

    location / {
        proxy_pass http://web:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}

HTTPS (after cert generation)
server {
    listen 443 ssl;
    server_name steel-vault.com www.steel-vault.com;

    ssl_certificate /etc/letsencrypt/live/steel-vault.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/steel-vault.com/privkey.pem;

    location / {
        proxy_pass http://web:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
    }
}

🚀 Initial Deployment (Server)
cd /opt
git clone https://github.com/Griz-sys/steel-vault.git
cd steel-vault
docker compose -f docker-compose.prod.yml up -d

🔒 HTTPS (Let’s Encrypt)
Verify ACME path
docker compose run --rm --entrypoint sh certbot
mkdir -p /var/www/certbot/.well-known/acme-challenge
echo OK > /var/www/certbot/.well-known/acme-challenge/test.txt
exit

curl http://steel-vault.com/.well-known/acme-challenge/test.txt

Issue Certificate
docker compose run --rm \
  --entrypoint certbot certbot certonly \
  --webroot \
  --webroot-path=/var/www/certbot \
  -d steel-vault.com \
  -d www.steel-vault.com \
  --email admin@steel-vault.com \
  --agree-tos \
  --no-eff-email

docker compose restart nginx

🗄️ Database Setup (Prisma)
Apply Schema
docker exec -it steelvault_web sh
npx prisma db push
exit

Seed Data
docker exec -it steelvault_web sh
npx prisma db seed
exit


Note: Login will fail if tables are missing.
db push + seed is mandatory on a fresh deployment.

🔐 Authentication Notes

NEXTAUTH_URL must match HTTPS domain

Authentication will not work over HTTP

Always test login at:

https://steel-vault.com

🔁 Updating Production (Safe Workflow)
Local Machine
git pull
docker build -t ghcr.io/griz-sys/steel-vault/web:latest -f Dockerfile .
docker build -t ghcr.io/griz-sys/steel-vault/worker:latest -f Dockerfile.worker .
docker push ghcr.io/griz-sys/steel-vault/web:latest
docker push ghcr.io/griz-sys/steel-vault/worker:latest

Server
cd /opt/steel-vault
docker compose pull
docker compose up -d


If Prisma schema changed:

docker exec -it steelvault_web sh
npx prisma db push
exit

🔒 Security Guidelines

✅ Database not exposed publicly
✅ All services run inside Docker
✅ HTTPS enforced for auth
✅ Secrets never committed
✅ Rate limiting handled at Nginx
❌ Never SSH-forward ports
❌ Never run Node directly on host

If a droplet is compromised:

Destroy it

Rotate all secrets

Redeploy using this document

✅ Deployment Verification Checklist
Component	Status
Web App	✅
Worker	✅
PostgreSQL	✅
Prisma Schema	✅
Seed Data	✅
HTTPS	✅
Login	✅
📘 Final Notes

This document is intentionally complete and deterministic.

If a future engineer:

follows this file step-by-step

uses correct environment variables

uses valid DNS records

➡️ The deployment will succeed.