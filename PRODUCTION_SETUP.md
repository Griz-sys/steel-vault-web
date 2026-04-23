# Steel Vault – Complete Production Setup & Deployment Guide

**Last Updated:** April 20, 2026  
**Status:** Production Ready  
**Version:** 1.0

This is a **comprehensive, reproducible guide** for setting up, maintaining, and recovering the entire Steel Vault production environment. This document contains all necessary information for any developer to fully understand and manage the deployment.

---

## Table of Contents

1. [Overview](#overview)
2. [Architecture & Components](#architecture--components)
3. [Infrastructure Setup](#infrastructure-setup)
4. [Docker Compose Configuration](#docker-compose-configuration)
5. [Database Setup & Management](#database-setup--management)
6. [SSL/HTTPS Configuration](#ssltls-configuration)
7. [Nginx Configuration](#nginx-configuration)
8. [File Storage (DigitalOcean Spaces)](#file-storage-digitalocean-spaces)
9. [Email Configuration (ZeptoMail)](#email-configuration-zeptomail)
10. [User & Client Setup](#user--client-setup)
11. [Deployment & Updates](#deployment--updates)
12. [Backup & Restore Procedures](#backup--restore-procedures)
13. [Automated Tasks (Cron Jobs)](#automated-tasks-cron-jobs)
14. [Environment Variables Reference](#environment-variables-reference)
15. [Troubleshooting](#troubleshooting)
16. [Data Loss Prevention](#data-loss-prevention)

---

## Overview

### What Is Steel Vault?

Steel Vault is a Next.js + Node.js web application for managing construction projects, drawings, and documentation with multi-user support, file uploads up to 20GB, and automated backup infrastructure.

### Current Production Setup

- **Domain:** steel-vault.com
- **SSL:** Valid Let's Encrypt certificate (expires July 19, 2026)
- **Hosting:** DigitalOcean Droplet (Ubuntu 24.04 LTS)
- **Container Registry:** GitHub Container Registry (ghcr.io/griz-sys)
- **Database:** PostgreSQL 15-alpine
- **Storage:** DigitalOcean Spaces (S3-compatible)
- **Email:** ZeptoMail (Zoho)
- **Automation:** Docker Compose + Cron jobs

### Access Points

| Service  | URL                                                      | Purpose                    |
| -------- | -------------------------------------------------------- | -------------------------- |
| Web App  | https://steel-vault.com                                  | Frontend UI                |
| Admin    | https://steel-vault.com (login as admin@steel-vault.com) | Admin panel                |
| Database | localhost:5432                                           | PostgreSQL (internal only) |
| Nginx    | port 80/443                                              | HTTP/HTTPS reverse proxy   |

---

## Architecture & Components

### Production Stack Diagram

```
┌─────────────────────────────────────────────────────────┐
│                   Internet / Users                       │
└────────────────────────┬────────────────────────────────┘
                         │ HTTPS 443
                         ▼
┌─────────────────────────────────────────────────────────┐
│              Nginx Reverse Proxy Container               │
│  • Listens on 80 (HTTP) → redirects to 443 (HTTPS)     │
│  • Listens on 443 with Let's Encrypt SSL cert          │
│  • Client max upload: 20GB                             │
│  • Rate limiting, gzip compression, HSTS               │
└─────────────────────────┬───────────────────────────────┘
                          │ proxy_pass http://web:3000
                          ▼
┌──────────┬────────────────────┬──────────┬──────────────┐
│          │                    │          │              │
▼          ▼                    ▼          ▼              ▼
PostgreSQL Next.js             Node.js    Node.js       Nginx Logs
DB         Web App             Worker 1   Worker 2      Volume
Container  Container           Container  Container
Port 5432  Port 3000           Async Jobs Async Jobs

└──────────┬────────────────────┬──────────┬──────────────┘
           │                    │          │
           └────────────────────┴──────────┘
                        │
       All on Docker bridge network "steel-vault"

External Services:
├─ DigitalOcean Spaces (s3://)  → File uploads
├─ ZeptoMail                    → Email notifications
└─ Let's Encrypt (Certbot)      → SSL certificates
```

### Container Services (5 total)

| Container   | Image                                      | Port       | Purpose                         |
| ----------- | ------------------------------------------ | ---------- | ------------------------------- |
| **db**      | postgres:15-alpine                         | 5432       | PostgreSQL database             |
| **web**     | ghcr.io/griz-sys/steel-vault/web:latest    | 3000       | Next.js application             |
| **worker1** | ghcr.io/griz-sys/steel-vault/worker:latest | (internal) | Background job processor        |
| **worker2** | ghcr.io/griz-sys/steel-vault/worker:latest | (internal) | Background job processor        |
| **nginx**   | nginx:alpine                               | 80, 443    | Reverse proxy + SSL termination |

### Data Flow

```
User Request → HTTPS (443) → Nginx Container
                               ↓
                    Proxy to Next.js (3000)
                               ↓
                    Routes to API endpoints
                               ↓
            Query PostgreSQL ← → Upload to Spaces
                               ↓
                    Send Email via ZeptoMail
                               ↓
                    Response back to User
```

---

## Infrastructure Setup

### Hosting Provider

**DigitalOcean Droplet Specifications:**

- **OS:** Ubuntu 24.04 LTS
- **CPU:** 2+ vCPU recommended
- **RAM:** 4GB minimum, 8GB recommended
- **Storage:** 50GB+ SSD
- **Region:** blr1 (Bangalore)
- **Networking:** IPv4 address assigned to steel-vault.com

### Initial Server Setup (One-time)

If starting fresh, follow these steps:

```bash
# 1. SSH into droplet as root
ssh root@<droplet_ip>

# 2. Create non-root user
adduser steelvault
usermod -aG sudo steelvault
su - steelvault

# 3. Update system
sudo apt update && sudo apt upgrade -y

# 4. Install Docker
curl -fsSL https://get.docker.com -o get-docker.sh
sudo sh get-docker.sh
sudo usermod -aG docker steelvault

# 5. Install Docker Compose
sudo apt install -y docker-compose-plugin

# 6. Install utilities
sudo apt install -y git curl wget nginx certbot python3-certbot-nginx
```

### Directory Structure on Droplet

All application files are in `/opt/steel-vault/`:

```
/opt/steel-vault/
├── docker-compose.prod.yml          # Production compose file
├── nginx/
│   ├── nginx.conf                   # Nginx configuration
│   ├── ssl/
│   │   └── certs/
│   │       ├── fullchain.pem        # SSL certificate chain
│   │       └── privkey.pem          # SSL private key
│   └── logs/                        # Nginx access/error logs
├── src/                             # Application source code
├── prisma/
│   ├── schema.prisma                # Database schema
│   └── migrations/                  # Database migrations
├── .env.prod                        # Production environment variables
├── backup-db.sh                     # Database backup script
└── [other source files]
```

### SSL Certificate Location

```
/etc/letsencrypt/live/steel-vault.com/
├── fullchain.pem     # Copy to /opt/steel-vault/nginx/ssl/certs/
├── privkey.pem       # Copy to /opt/steel-vault/nginx/ssl/certs/
├── cert.pem
└── chain.pem

Production copies (used by Docker):
/opt/steel-vault/nginx/ssl/certs/
├── fullchain.pem
└── privkey.pem
```

---

## Docker Compose Configuration

### File Location & Contents

**File:** `docker-compose.prod.yml` (at `/opt/steel-vault/`)

```yaml
version: "3.8"

services:
  # PostgreSQL Database
  db:
    image: postgres:15-alpine
    container_name: steelvault_db
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB}
    volumes:
      - postgres_data:/var/lib/postgresql/data
    ports:
      - "5432:5432"
    networks:
      - steel-vault
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres"]
      interval: 10s
      timeout: 5s
      retries: 5

  # Next.js Web Application
  web:
    image: ${WEB_IMAGE}
    container_name: steelvault_web
    depends_on:
      db:
        condition: service_healthy
    environment:
      DATABASE_URL: ${DATABASE_URL}
      NEXTAUTH_SECRET: ${NEXTAUTH_SECRET}
      NEXTAUTH_URL: ${NEXTAUTH_URL}
      SPACES_BUCKET: ${SPACES_BUCKET}
      SPACES_REGION: ${SPACES_REGION}
      SPACES_ENDPOINT: ${SPACES_ENDPOINT}
      SPACES_ACCESS_KEY: ${SPACES_ACCESS_KEY}
      SPACES_SECRET_KEY: ${SPACES_SECRET_KEY}
      SPACES_CDN_URL: ${SPACES_CDN_URL}
      ZEPTOMAIL_API_KEY: ${ZEPTOMAIL_API_KEY}
      ZEPTOMAIL_FROM: ${ZEPTOMAIL_FROM}
      ZEPTOMAIL_FROM_NAME: ${ZEPTOMAIL_FROM_NAME}
    ports:
      - "3000:3000"
    networks:
      - steel-vault
    restart: unless-stopped
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:3000/api/health"]
      interval: 30s
      timeout: 10s
      retries: 3

  # Background Worker 1
  worker1:
    image: ${WORKER_IMAGE}
    container_name: steelvault_worker1
    depends_on:
      db:
        condition: service_healthy
    environment:
      DATABASE_URL: ${DATABASE_URL}
      SPACES_BUCKET: ${SPACES_BUCKET}
      SPACES_REGION: ${SPACES_REGION}
      SPACES_ENDPOINT: ${SPACES_ENDPOINT}
      SPACES_ACCESS_KEY: ${SPACES_ACCESS_KEY}
      SPACES_SECRET_KEY: ${SPACES_SECRET_KEY}
    networks:
      - steel-vault
    restart: unless-stopped

  # Background Worker 2
  worker2:
    image: ${WORKER_IMAGE}
    container_name: steelvault_worker2
    depends_on:
      db:
        condition: service_healthy
    environment:
      DATABASE_URL: ${DATABASE_URL}
      SPACES_BUCKET: ${SPACES_BUCKET}
      SPACES_REGION: ${SPACES_REGION}
      SPACES_ENDPOINT: ${SPACES_ENDPOINT}
      SPACES_ACCESS_KEY: ${SPACES_ACCESS_KEY}
      SPACES_SECRET_KEY: ${SPACES_SECRET_KEY}
    networks:
      - steel-vault
    restart: unless-stopped

  # Nginx Reverse Proxy
  nginx:
    image: nginx:alpine
    container_name: steelvault_nginx
    depends_on:
      - web
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./nginx/nginx.conf:/etc/nginx/nginx.conf:ro
      - ./nginx/ssl/certs:/etc/nginx/ssl/certs:ro
      - nginx_logs:/var/log/nginx
    networks:
      - steel-vault
    restart: unless-stopped

volumes:
  postgres_data:
    driver: local
  nginx_logs:
    driver: local

networks:
  steel-vault:
    driver: bridge
```

### Docker Compose Commands

```bash
# Start all services
docker compose -f docker-compose.prod.yml up -d

# Stop all services
docker compose -f docker-compose.prod.yml down

# View logs
docker compose -f docker-compose.prod.yml logs -f web

# View specific container logs
docker logs steelvault_web -f

# Restart a service
docker compose -f docker-compose.prod.yml restart web

# Check service status
docker compose -f docker-compose.prod.yml ps
```

---

## Database Setup & Management

### Database Configuration

**Database Credentials:**

- **User:** postgres
- **Password:** energy@star
- **Host:** localhost (inside container) or db (between containers)
- **Port:** 5432
- **Database Name:** steelvault_prod

**Prisma Configuration:**

```
DATABASE_URL="postgresql://steelvault_user:energy@star@localhost:5432/steelvault_prod?schema=public"
```

### Database Schema

The schema is defined in `prisma/schema.prisma` and deployed via migrations:

**Tables Created:**

- `Client` — Companies/clients
- `User` — System users (admin, client, employee)
- `Project` — Construction projects
- `ProjectDrawing` — Technical drawings
- `ProjectPackage` — Document packages
- `ProjectRFI` — Request for Information
- `DocumentLog` — Document tracking
- `Job` — Background job queue
- `Upload` — File upload tracking

### Prisma Migrations

**Initial Setup:**

```bash
# Generate Prisma client
npx prisma generate

# Apply all migrations
npx prisma migrate deploy

# View schema
npx prisma studio
```

**Existing Migrations (Applied on April 20, 2026):**

1. `20251231104840_init` — Initial schema
2. `20260106065203_add_unique_sol_project_no` — Project number uniqueness
3. `20260108101442_add_documentlog_fields` — Document tracking fields
4. `20260108104415_add_issue_date_to_documentlog` — Date field

### Interacting with Database

**Connect to PostgreSQL:**

```bash
# From droplet
PGPASSWORD=energy@star psql -h localhost -U postgres -d steelvault_prod

# From Docker container
docker exec -it steelvault_db psql -U postgres -d steelvault_prod
```

**Useful Queries:**

```sql
-- Check users
SELECT id, email, user_type, created_at FROM "User" ORDER BY created_at DESC;

-- Check clients
SELECT id, name, created_at FROM "Client" ORDER BY created_at DESC;

-- Check projects
SELECT id, project_name, client_id FROM "Project" LIMIT 10;

-- Check recent uploads
SELECT id, file_name, file_size, uploaded_at FROM "Upload" ORDER BY uploaded_at DESC LIMIT 10;

-- Count jobs in queue
SELECT status, COUNT(*) FROM "Job" GROUP BY status;
```

---

## SSL/TLS Configuration

### Certificate Details

| Property         | Value                                  |
| ---------------- | -------------------------------------- |
| Domain           | steel-vault.com                        |
| Provider         | Let's Encrypt (Certbot)                |
| Issue Date       | April 20, 2026                         |
| Expiry Date      | July 19, 2026 (89 days)                |
| Certificate Path | /etc/letsencrypt/live/steel-vault.com/ |
| Key Type         | RSA 2048                               |

### Certificate Files

```
/etc/letsencrypt/live/steel-vault.com/
├── privkey.pem       → Private key (never share)
├── fullchain.pem     → Full certificate chain (used in nginx)
├── cert.pem          → Just the certificate
└── chain.pem         → Intermediate certificates

These are SYMLINKED to actual files in /etc/letsencrypt/archive/
```

### Certificate Verification

```bash
# Check certificate expiry
openssl x509 -in /etc/letsencrypt/live/steel-vault.com/fullchain.pem -noout -dates

# Expected output:
# notBefore=Apr 20 12:00:00 2026 GMT
# notAfter=Jul 19 12:00:00 2026 GMT

# Verify certificate chain
openssl verify -CAfile /etc/letsencrypt/live/steel-vault.com/chain.pem \
  /etc/letsencrypt/live/steel-vault.com/cert.pem
```

### Manual Certificate Renewal

```bash
# Renew all certificates
sudo certbot renew

# Renew specific domain
sudo certbot renew --cert-name steel-vault.com

# Force renewal (dry-run first)
sudo certbot renew --force-renewal --dry-run
sudo certbot renew --force-renewal

# After renewal, copy to Docker directory
sudo cp /etc/letsencrypt/live/steel-vault.com/fullchain.pem \
  /opt/steel-vault/nginx/ssl/certs/
sudo cp /etc/letsencrypt/live/steel-vault.com/privkey.pem \
  /opt/steel-vault/nginx/ssl/certs/

# Fix permissions
sudo chown steelvault:steelvault /opt/steel-vault/nginx/ssl/certs/*
```

### Automatic Renewal (Cron)

**Cron Job:** `/etc/cron.d/ssl-renewal`

```bash
# Daily renewal check at 2 AM
0 2 * * * steelvault /usr/bin/certbot renew --quiet && cp /etc/letsencrypt/live/steel-vault.com/fullchain.pem /opt/steel-vault/nginx/ssl/certs/ && cp /etc/letsencrypt/live/steel-vault.com/privkey.pem /opt/steel-vault/nginx/ssl/certs/ && chown steelvault:steelvault /opt/steel-vault/nginx/ssl/certs/* 2>&1 | logger -t ssl-renewal
```

**To view/edit cron jobs:**

```bash
sudo crontab -e

# Or view cron logs
grep CRON /var/log/syslog | tail -20
```

---

## Nginx Configuration

### Configuration File

**Location:** `/opt/steel-vault/nginx/nginx.conf`

```nginx
user nginx;
worker_processes auto;
error_log /var/log/nginx/error.log warn;
pid /var/run/nginx.pid;

events {
    worker_connections 10240;
    use epoll;
}

http {
    include /etc/nginx/mime.types;
    default_type application/octet-stream;

    log_format main '$remote_addr - $remote_user [$time_local] "$request" '
                    '$status $body_bytes_sent "$http_referer" '
                    '"$http_user_agent" "$http_x_forwarded_for" '
                    'rt=$request_time uct="$upstream_connect_time" '
                    'uht="$upstream_header_time" urt="$upstream_response_time"';

    access_log /var/log/nginx/access.log main;

    sendfile on;
    tcp_nopush on;
    tcp_nodelay on;
    keepalive_timeout 65;
    types_hash_max_size 2048;
    client_max_body_size 20G;

    # Rate limiting
    limit_req_zone $binary_remote_addr zone=api:10m rate=10r/s;
    limit_req_zone $binary_remote_addr zone=upload:10m rate=2r/s;

    # Gzip compression
    gzip on;
    gzip_vary on;
    gzip_min_length 1000;
    gzip_types text/plain text/css text/xml text/javascript
               application/x-javascript application/xml+rss
               application/json application/javascript;

    # Upstream backend
    upstream web {
        server web:3000;
    }

    # HTTP → HTTPS redirect
    server {
        listen 80 default_server;
        server_name _;
        return 301 https://$host$request_uri;
    }

    # HTTPS server
    server {
        listen 443 ssl http2 default_server;
        listen [::]:443 ssl http2 default_server;
        server_name steel-vault.com;

        # SSL certificates
        ssl_certificate /etc/nginx/ssl/certs/fullchain.pem;
        ssl_certificate_key /etc/nginx/ssl/certs/privkey.pem;
        ssl_session_timeout 1d;
        ssl_session_cache shared:SSL:50m;
        ssl_session_tickets off;
        ssl_protocols TLSv1.2 TLSv1.3;
        ssl_ciphers ECDHE-RSA-AES128-GCM-SHA256:HIGH:!aNULL:!MD5;
        ssl_prefer_server_ciphers on;

        # Security headers
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
        add_header X-Frame-Options "SAMEORIGIN" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-XSS-Protection "1; mode=block" always;

        # Rate limiting
        location ~ ^/api/ {
            limit_req zone=api burst=20 nodelay;
            proxy_pass http://web;
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
            proxy_read_timeout 60s;
        }

        location ~ ^/api/upload {
            limit_req zone=upload burst=5 nodelay;
            proxy_pass http://web;
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
            proxy_read_timeout 300s;
            proxy_request_buffering off;
        }

        # All other requests
        location / {
            proxy_pass http://web;
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
            proxy_redirect off;
        }
    }
}
```

### Key Configuration Points

| Setting                | Value            | Why                                                   |
| ---------------------- | ---------------- | ----------------------------------------------------- |
| `client_max_body_size` | 20G              | Allow large file uploads                              |
| `worker_processes`     | auto             | Use all CPU cores for performance                     |
| `keepalive_timeout`    | 65s              | Balance between resource use and client compatibility |
| `ssl_protocols`        | TLSv1.2, TLSv1.3 | Modern secure protocols                               |
| `gzip`                 | on               | Compress content to reduce bandwidth                  |
| `rate limit (api)`     | 10r/s            | Prevent API abuse                                     |
| `rate limit (upload)`  | 2r/s             | Prevent upload flooding                               |

### Testing Nginx Configuration

```bash
# Validate configuration
docker exec steelvault_nginx nginx -t

# View access logs
tail -f /opt/steel-vault/nginx/logs/access.log

# Test from outside droplet
curl -I https://steel-vault.com
# Should return 200 OK with SSL info
```

---

## File Storage (DigitalOcean Spaces)

### Spaces Configuration

| Property    | Value                                                     |
| ----------- | --------------------------------------------------------- |
| Bucket Name | steelvault-bucket                                         |
| Region      | blr1 (Bangalore)                                          |
| Endpoint    | https://blr1.digitaloceanspaces.com                       |
| Access Key  | DO00XXXXXXXXXXXXXXXXX (see .env.prod)                      |
| Secret Key  | XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX (see .env.prod)     |
| CDN URL     | https://steelvault-bucket.blr1.cdn.digitaloceanspaces.com |

### Directory Structure in Spaces

```
s3://steelvault-bucket/
├── projects/
│   ├── {projectId}/
│   │   ├── drawings/
│   │   ├── documents/
│   │   └── uploads/
├── backups/
│   ├── steelvault_db_20260420_123420.sql.gz
│   ├── steelvault_db_20260421_030000.sql.gz
│   └── [daily backups]
└── temp/
    └── [temporary upload files]
```

### File Upload Process

1. **Frontend:** User selects file in web UI
2. **Validation:** Checked against max size (20GB)
3. **Upload:** Transit to Next.js backend
4. **Storage:** Uploaded to DigitalOcean Spaces via AWS SDK
5. **Database:** Record created in `Upload` table with metadata
6. **Cleanup:** Temporary files deleted

### Using AWS CLI with Spaces

```bash
# List all files in bucket
aws s3 ls s3://steelvault-bucket/ \
  --endpoint-url https://blr1.digitaloceanspaces.com \
  --region blr1

# List backup files
aws s3 ls s3://steelvault-bucket/backups/ \
  --endpoint-url https://blr1.digitaloceanspaces.com \
  --region blr1

# Download a file
aws s3 cp s3://steelvault-bucket/backups/steelvault_db_20260420_123420.sql.gz ~/download.sql.gz \
  --endpoint-url https://blr1.digitaloceanspaces.com \
  --region blr1

# Delete old backups (example)
aws s3 rm s3://steelvault-bucket/backups/steelvault_db_20260410_030000.sql.gz \
  --endpoint-url https://blr1.digitaloceanspaces.com \
  --region blr1
```

### Environment Variables (in .env.prod)

```env
SPACES_BUCKET=steelvault-bucket
SPACES_REGION=blr1
SPACES_ENDPOINT=https://blr1.digitaloceanspaces.com
SPACES_ACCESS_KEY=DO00XXXXXXXXXXXXXXXXX
SPACES_SECRET_KEY=XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
SPACES_CDN_URL=https://steelvault-bucket.blr1.cdn.digitaloceanspaces.com
```

---

## Email Configuration (ZeptoMail)

### ZeptoMail Setup

| Property     | Value                                                                                                                                                            |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider     | ZeptoMail (Zoho)                                                                                                                                                 |
| API Endpoint | https://api.zeptomail.com                                                                                                                                        |
| From Address | noreply@steel-vault.com                                                                                                                                          |
| From Name    | Steel Vault                                                                                                                                                      |
| API Key      | Zoho-enczapikey PHtE6r1YR7u/jDN58RIFtva4EsGiMIt4qOwxflRC5NxGD/ZQHU1XqoojmzSzr0h4BvBER/LNwd09teuctLjXdjm7YzoaWmqyqK3sx/VYSPOZsbq6x00et1wefkHYUYbud9Vi0y3evNnZNA== |

### Environment Variables

```env
ZEPTOMAIL_API_KEY=Zoho-enczapikey PHtE6r1YR7u/...
ZEPTOMAIL_FROM=noreply@steel-vault.com
ZEPTOMAIL_FROM_NAME=Steel Vault
```

### Testing Email

```bash
# SSH into droplet
ssh steelvault@<droplet_ip>

# Test email sending from container
docker exec steelvault_web curl -X POST https://api.zeptomail.com/v1.1/email \
  -H "Authorization: Bearer <API_KEY>" \
  -H "Content-Type: application/json" \
  -d '{
    "from": {"address": "noreply@steel-vault.com"},
    "to": [{"email_address": {"address": "test@example.com"}}],
    "subject": "Test Email",
    "htmlbody": "<p>This is a test email</p>"
  }'
```

### Transactional Emails Sent By

- User registration confirmation
- Password reset
- Project sharing notifications
- Document upload notifications
- Admin alerts

---

## User & Client Setup

### Admin User

**Email:** admin@steel-vault.com  
**Password:** Tsd@sol1#  
**User Type:** admin  
**Permissions:** Full system access

### Creating Users (SQL Method)

```sql
-- Create a client PM user
INSERT INTO "User" (email, password, user_type, client_id, name, created_at, updated_at)
VALUES (
  'john@fineline.com',
  '$2b$10$...', -- bcrypt hash of password
  'client',
  37,  -- Fineline Steel client ID
  'John Davis',
  NOW(),
  NOW()
);

-- Create an employee user
INSERT INTO "User" (email, password, user_type, client_id, name, created_at, updated_at)
VALUES (
  'aman@steelvault.com',
  '$2b$10$...',
  'employee',
  NULL,  -- Internal employees don't have client_id
  'Aman Kumar',
  NOW(),
  NOW()
);
```

### Current Users (Established April 20, 2026)

**Admin:**
| Email | Role |
|-------|------|
| admin@steel-vault.com | Admin (full access) |

**Fineline Steel Clients (Client PMs):**
| Email | Name | Type |
|-------|------|------|
| john@fineline.com | John Davis | client |
| alice@fineline.com | Alice Johnson | client |
| sarah@fineline.com | Sarah Williams | client |

**Employees (Internal):**
| Email | Name | Type |
|-------|------|------|
| aman@steelvault.com | Aman Kumar | employee |
| utkarsh@steelvault.com | Utkarsh Singh | employee |
| paul@steelvault.com | Paul Mitchell | employee |

### Client Setup

**Fineline Steel**

- **Client ID:** 37
- **Company Name:** Fineline Steel
- **Created:** April 20, 2026
- **Associated Users:** John, Alice, Sarah (3 PMs), Aman, Utkarsh, Paul (3 employees)

---

## Deployment & Updates

### Deployment Process

**Initial Deployment (Already Completed):**

1. Prepare `.env.prod` with all credentials
2. SSH into droplet: `ssh steelvault@<ip>`
3. Clone repository: `git clone <repo> /opt/steel-vault`
4. Start containers: `docker compose -f docker-compose.prod.yml up -d`
5. Verify health: `docker compose -f docker-compose.prod.yml ps`

### Updating the Application

#### Scenario 1: Update Frontend/Backend Code

```bash
# 1. SSH into droplet
ssh steelvault@<droplet_ip>
cd /opt/steel-vault

# 2. Pull latest code
git pull origin main

# 3. Rebuild Next.js static assets (if needed)
npm run build

# 4. Restart web container
docker compose -f docker-compose.prod.yml restart web

# 5. Verify
curl -I https://steel-vault.com
```

#### Scenario 2: Update Docker Images

```bash
# 1. SSH into droplet
ssh steelvault@<droplet_ip>
cd /opt/steel-vault

# 2. Pull latest images from GitHub Container Registry
docker compose -f docker-compose.prod.yml pull

# 3. Restart containers with new images
docker compose -f docker-compose.prod.yml up -d

# 4. Clean up old images
docker image prune -a --force
```

#### Scenario 3: Apply Database Migration

```bash
# 1. SSH into droplet
ssh steelvault@<droplet_ip>
cd /opt/steel-vault

# 2. Pull latest code (migrations included)
git pull origin main

# 3. Run migration inside container
docker exec steelvault_web npx prisma migrate deploy

# 4. Verify migration
docker exec steelvault_db psql -U postgres -d steelvault_prod -c "SELECT name FROM _prisma_migrations ORDER BY finished_at DESC LIMIT 5;"
```

#### Scenario 4: Update Environment Variables

```bash
# 1. Edit .env.prod
vim /opt/steel-vault/.env.prod

# 2. Restart containers to load new variables
docker compose -f docker-compose.prod.yml restart

# 3. Verify
docker compose -f docker-compose.prod.yml logs web | grep "Loaded environment"
```

### Rollback Procedure

If something breaks after an update:

```bash
# 1. Revert code changes
cd /opt/steel-vault
git reset --hard HEAD~1
git pull

# 2. Revert Docker images to previous tag
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d

# 3. Check logs for errors
docker compose -f docker-compose.prod.yml logs web

# 4. Rollback database if needed
# See "Restore from Backup" section below
```

---

## Backup & Restore Procedures

### Automated Backups

**Schedule:** Daily at 3:00 AM UTC

**Location:** DigitalOcean Spaces → `s3://steelvault-bucket/backups/`

**Backup Script:**

```bash
#!/bin/bash

# Steel Vault Database Backup Script with S3 Upload
set -e

# Credentials loaded from .env.prod environment variables
export AWS_ACCESS_KEY_ID="${SPACES_ACCESS_KEY}"
export AWS_SECRET_ACCESS_KEY="${SPACES_SECRET_KEY}"

SPACES_ENDPOINT="${SPACES_ENDPOINT:-https://blr1.digitaloceanspaces.com}"
SPACES_BUCKET="${SPACES_BUCKET:-steelvault-bucket}"
SPACES_REGION="blr1"
BACKUP_DIR="/tmp/db-backups"
DB_USER="${POSTGRES_USER:-postgres}"
DB_NAME="${POSTGRES_DB:-steelvault_prod}"
LOG_FILE="/var/log/db-backup.log"

TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="$BACKUP_DIR/steelvault_db_$TIMESTAMP.sql.gz"

log_message() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

log_message "Starting database backup..."

mkdir -p "$BACKUP_DIR"

# Dump and compress database
if pg_dump -U "$DB_USER" -d "$DB_NAME" 2>> "$LOG_FILE" | gzip > "$BACKUP_FILE"; then
    log_message "Database dump and compression completed"
    
    SIZE=$(du -h "$BACKUP_FILE" | cut -f1)
    log_message "Backup size: $SIZE"
    
    # Upload to DigitalOcean Spaces
    if aws s3 cp "$BACKUP_FILE" "s3://$SPACES_BUCKET/backups/" \
        --endpoint-url "$SPACES_ENDPOINT" \
        --region "$SPACES_REGION" 2>> "$LOG_FILE"; then
        
        log_message "✅ Backup uploaded to S3: s3://$SPACES_BUCKET/backups/steelvault_db_$TIMESTAMP.sql.gz"
        
        # Keep only last 3 local backups
        log_message "Cleaning up old local backups (keeping last 3)..."
        ls -t "$BACKUP_DIR"/steelvault_db_*.sql.gz 2>/dev/null | tail -n +4 | xargs -r rm
        
        log_message "✅ Database backup completed successfully"
        exit 0
    else
        log_message "❌ ERROR: Failed to upload backup to S3"
        exit 1
    fi
else
    log_message "❌ ERROR: Failed to dump database"
    rm -f "$BACKUP_FILE"
    exit 1
fi
```

### Manual Backup

```bash
# On droplet
/usr/local/bin/backup-db.sh

# Output: ✅ Backup created and uploaded: /tmp/db-backups/steelvault_db_20260420_030000.sql.gz
```

### List All Backups

```bash
aws s3 ls s3://steelvault-bucket/backups/ \
  --endpoint-url https://blr1.digitaloceanspaces.com \
  --region blr1 \
  --human-readable \
  --summarize
```

### Restore from Backup

#### Option A: Restore to Same Database (Destructive)

```bash
# 1. Download backup
aws s3 cp s3://steelvault-bucket/backups/steelvault_db_20260420_030000.sql.gz ~/backup.sql.gz \
  --endpoint-url https://blr1.digitaloceanspaces.com \
  --region blr1

# 2. Drop current database
PGPASSWORD=energy@star psql -h localhost -U postgres -c "DROP DATABASE steelvault_prod;"

# 3. Create new database
PGPASSWORD=energy@star psql -h localhost -U postgres -c "CREATE DATABASE steelvault_prod;"

# 4. Restore from backup
gunzip < ~/backup.sql.gz | PGPASSWORD=energy@star psql -h localhost -U postgres -d steelvault_prod

# 5. Verify
PGPASSWORD=energy@star psql -h localhost -U postgres -d steelvault_prod -c "SELECT COUNT(*) FROM \"User\";"
```

#### Option B: Restore to New Database (Safe Test)

```bash
# 1. Download backup
aws s3 cp s3://steelvault-bucket/backups/steelvault_db_20260420_030000.sql.gz ~/backup.sql.gz \
  --endpoint-url https://blr1.digitaloceanspaces.com \
  --region blr1

# 2. Create new test database
PGPASSWORD=energy@star psql -h localhost -U postgres -c "CREATE DATABASE steelvault_test;"

# 3. Restore to test database
gunzip < ~/backup.sql.gz | PGPASSWORD=energy@star psql -h localhost -U postgres -d steelvault_test

# 4. Query test database
PGPASSWORD=energy@star psql -h localhost -U postgres -d steelvault_test -c "SELECT COUNT(*) FROM \"User\";"

# 5. When satisfied, swap with production
PGPASSWORD=energy@star psql -h localhost -U postgres << EOF
DROP DATABASE steelvault_prod;
ALTER DATABASE steelvault_test RENAME TO steelvault_prod;
EOF
```

### Backup Retention Policy

| Age        | Storage       | Action                      |
| ---------- | ------------- | --------------------------- |
| 0-7 days   | Local + Cloud | Kept                        |
| 8-30 days  | Cloud only    | Kept                        |
| 31-90 days | Cloud only    | Kept                        |
| 90+ days   | Manual only   | Should delete to save costs |

---

## Automated Tasks (Cron Jobs)

### SSL Certificate Auto-Renewal

**File:** `/etc/cron.d/ssl-renewal`

**Schedule:** Daily at 2:00 AM UTC

**Command:**

```bash
0 2 * * * steelvault /usr/bin/certbot renew --quiet && cp /etc/letsencrypt/live/steel-vault.com/fullchain.pem /opt/steel-vault/nginx/ssl/certs/ && cp /etc/letsencrypt/live/steel-vault.com/privkey.pem /opt/steel-vault/nginx/ssl/certs/ && chown steelvault:steelvault /opt/steel-vault/nginx/ssl/certs/* 2>&1 | logger -t ssl-renewal
```

**What it does:**

1. Attempts to renew certificate (only renews if < 30 days from expiry)
2. Copies renewed cert to Docker mount point
3. Sets correct file permissions
4. Logs result to syslog

### Database Backup

**File:** `/etc/cron.d/db-backup`

**Schedule:** Daily at 3:00 AM UTC

**Command:**

```bash
0 3 * * * steelvault /usr/local/bin/backup-db.sh 2>&1 | logger -t db-backup
```

**What it does:**

1. Dumps PostgreSQL database
2. Compresses with gzip
3. Uploads to DigitalOcean Spaces
4. Keeps last 3 local copies
5. Logs result to syslog

### Viewing Cron Jobs

```bash
# View all cron jobs
sudo crontab -l

# View system cron jobs
sudo cat /etc/cron.d/ssl-renewal
sudo cat /etc/cron.d/db-backup

# View cron logs
grep CRON /var/log/syslog | tail -20

# View specific task logs
grep ssl-renewal /var/log/syslog | tail -10
grep db-backup /var/log/syslog | tail -10
```

### Manual Cron Job Execution

```bash
# Test SSL renewal (dry-run)
certbot renew --dry-run

# Execute SQL renewal immediately
/usr/bin/certbot renew --quiet && cp /etc/letsencrypt/live/steel-vault.com/fullchain.pem /opt/steel-vault/nginx/ssl/certs/ && cp /etc/letsencrypt/live/steel-vault.com/privkey.pem /opt/steel-vault/nginx/ssl/certs/

# Execute database backup immediately
/usr/local/bin/backup-db.sh
```

---

## Environment Variables Reference

### Complete .env.prod File

```env
# ===== Database =====
POSTGRES_USER=postgres
POSTGRES_PASSWORD=energy@star
POSTGRES_DB=steelvault_prod
DB_USER=steelvault_user
DB_PASSWORD=energy@star
DB_NAME=steelvault_prod
DB_PORT=5432

DATABASE_URL="postgresql://steelvault_user:energy@star@localhost:5432/steelvault_prod?schema=public"

# ===== Authentication =====
NEXTAUTH_SECRET=fgy8h46QhNSYJVaji1sjEpZomEqv2KW9bAHDCJ8o0Vw=
NEXTAUTH_URL=https://steel-vault.com
BUILTIN_ADMIN_EMAIL=admin@steel-vault.com

# ===== DigitalOcean Spaces (S3-compatible File Storage) =====
SPACES_REGION=blr1
SPACES_ENDPOINT=https://blr1.digitaloceanspaces.com
SPACES_BUCKET=steelvault-bucket
SPACES_ACCESS_KEY=DO00XXXXXXXXXXXXXXXXX
SPACES_SECRET_KEY=XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX
SPACES_CDN_URL=https://steelvault-bucket.blr1.cdn.digitaloceanspaces.com

# ===== Docker Images =====
# Registry: ghcr.io/griz-sys (GitHub Container Registry)
WEB_IMAGE=ghcr.io/griz-sys/steel-vault/web:latest
WORKER_IMAGE=ghcr.io/griz-sys/steel-vault/worker:latest

# ===== SSL/HTTPS =====
SSL_DOMAIN=steel-vault.com
SSL_EMAIL=admin@steel-vault.com

# ===== Email (ZeptoMail) =====
ZEPTOMAIL_API_KEY=Zoho-enczapikey PHtE6r1YR7u/jDN58RIFtva4EsGiMIt4qOwxflRC5NxGD/ZQHU1XqoojmzSzr0h4BvBER/LNwd09teuctLjXdjm7YzoaWmqyqK3sx/VYSPOZsbq6x00et1wefkHYUYbud9Vi0y3evNnZNA==
ZEPTOMAIL_FROM=noreply@steel-vault.com
ZEPTOMAIL_FROM_NAME=Steel Vault

# ===== DigitalOcean =====
DO_TOKEN=your_do_token (if used)
DO_REGION=blr1
```

### Variable Explanations

| Variable          | Value                   | Required | Used By                       |
| ----------------- | ----------------------- | -------- | ----------------------------- |
| POSTGRES_USER     | postgres                | Yes      | PostgreSQL container          |
| POSTGRES_PASSWORD | energy@star             | Yes      | PostgreSQL container          |
| DATABASE_URL      | postgresql://...        | Yes      | Web + Workers (Prisma)        |
| NEXTAUTH_SECRET   | Random string           | Yes      | Web (NextAuth authentication) |
| NEXTAUTH_URL      | https://steel-vault.com | Yes      | Web (OAuth redirect)          |
| SPACES_BUCKET     | steelvault-bucket       | Yes      | Web (file uploads)            |
| SPACES_ACCESS_KEY | DO00...                 | Yes      | Web (AWS SDK)                 |
| SPACES_SECRET_KEY | /qrr...                 | Yes      | Web (AWS SDK)                 |
| ZEPTOMAIL_API_KEY | Zoho-enczapikey ...     | Yes      | Web (email sending)           |
| WEB_IMAGE         | ghcr.io/griz-sys/...    | Yes      | Docker Compose                |
| WORKER_IMAGE      | ghcr.io/griz-sys/...    | Yes      | Docker Compose                |

---

## Troubleshooting

### Common Issues & Solutions

#### Issue: HTTPS certificate expired or invalid

**Symptom:** Browser shows security warning when visiting https://steel-vault.com

**Diagnosis:**

```bash
openssl x509 -in /etc/letsencrypt/live/steel-vault.com/fullchain.pem -noout -dates
# Check if "notAfter" is in the past
```

**Solution:**

```bash
# Manual renewal
sudo certbot renew --force-renewal

# Copy to Docker directory
sudo cp /etc/letsencrypt/live/steel-vault.com/fullchain.pem /opt/steel-vault/nginx/ssl/certs/
sudo cp /etc/letsencrypt/live/steel-vault.com/privkey.pem /opt/steel-vault/nginx/ssl/certs/

# Fix permissions
sudo chown steelvault:steelvault /opt/steel-vault/nginx/ssl/certs/*

# Restart nginx
docker compose -f /opt/steel-vault/docker-compose.prod.yml restart nginx
```

---

#### Issue: Web application is down (500 error)

**Symptom:** https://steel-vault.com returns 500 Internal Server Error

**Diagnosis:**

```bash
cd /opt/steel-vault

# Check if containers are running
docker compose -f docker-compose.prod.yml ps

# Check web container logs
docker logs steelvault_web --tail 50

# Check database connection
docker exec steelvault_web curl http://db:5432/health
```

**Common Causes & Solutions:**

1. **Database connection failed:**

   ```bash
   # Restart database
   docker compose -f docker-compose.prod.yml restart db

   # Wait for it to be ready
   sleep 10

   # Restart web
   docker compose -f docker-compose.prod.yml restart web
   ```

2. **Environment variables not loaded:**

   ```bash
   # Verify .env.prod exists
   cat /opt/steel-vault/.env.prod

   # Restart web to reload
   docker compose -f docker-compose.prod.yml restart web
   ```

3. **Out of memory:**

   ```bash
   # Check system resources
   free -h
   df -h

   # Restart all containers
   docker compose -f docker-compose.prod.yml restart
   ```

---

#### Issue: File uploads failing with 413 error

**Symptom:** Uploading files > 2GB fails with "Request Entity Too Large" error

**Diagnosis:**

```bash
# Check nginx max body size
docker exec steelvault_nginx nginx -T | grep client_max_body_size
```

**Solution:**

```bash
# Edit nginx.conf
vim /opt/steel-vault/nginx/nginx.conf

# Change client_max_body_size to 20G (already done, verify it's there)
# client_max_body_size 20G;

# Restart nginx
docker compose -f docker-compose.prod.yml restart nginx
```

---

#### Issue: Database backup not running

**Symptom:** No backups appear in `s3://steelvault-bucket/backups/` after 3 AM

**Diagnosis:**

```bash
# Check cron log
grep db-backup /var/log/syslog | tail -20

# Check if AWS CLI is accessible
/home/steelvault/.local/bin/aws --version

# Test backup script manually
/usr/local/bin/backup-db.sh
```

**Solution:**

```bash
# If AWS CLI missing, reinstall
curl https://bootstrap.pypa.io/get-pip.py -o /tmp/get-pip.py
python3 /tmp/get-pip.py --user --break-system-packages
/home/steelvault/.local/bin/pip install --user awscli

# Fix cron job permissions
sudo chmod +x /usr/local/bin/backup-db.sh

# Test manually
/usr/local/bin/backup-db.sh

# Verify backup was created
aws s3 ls s3://steelvault-bucket/backups/ --endpoint-url https://blr1.digitaloceanspaces.com --region blr1
```

---

#### Issue: Email not sending

**Symptom:** Users report not receiving password reset emails

**Diagnosis:**

```bash
# Check WebContainer logs
docker logs steelvault_web | grep -i "zeptomail\|email" | tail -20

# Check if environment variable is loaded
docker exec steelvault_web printenv | grep ZEPTOMAIL
```

**Solution:**

```bash
# Verify ZeptoMail credentials in .env.prod
cat /opt/steel-vault/.env.prod | grep ZEPTOMAIL

# If missing or wrong, update them
vim /opt/steel-vault/.env.prod

# Restart web container
docker compose -f docker-compose.prod.yml restart web

# Wait for application to start
sleep 10

# Test email endpoint (if available)
curl -X POST http://localhost:3000/api/test-email \
  -H "Content-Type: application/json" \
  -d '{"email": "test@example.com"}'
```

---

#### Issue: High disk usage on droplet

**Symptom:** `df -h` shows root partition is 90%+ full

**Diagnosis:**

```bash
# Find large directories
du -sh /opt/steel-vault/*
du -sh /var/lib/docker/*
du -sh /tmp/*

# Check database size
docker exec steelvault_db psql -U postgres -d steelvault_prod -c "SELECT pg_size_pretty(pg_database_size('steelvault_prod'));"
```

**Solution:**

```bash
# Clean up old Docker images
docker image prune -a --force

# Clean up Docker volumes that are not in use
docker volume prune --force

# Clean up temp directory
sudo rm -rf /tmp/db-backups/*

#Check old backups in Spaces (delete manually via dashboard)
```

---

### Health Check Commands

Run these regularly to verify system health:

```bash
# Overall status
docker compose -f /opt/steel-vault/docker-compose.prod.yml ps

# Web app health
curl -I https://steel-vault.com

# Database connection
PGPASSWORD=energy@star psql -h localhost -U postgres -d steelvault_prod -c "SELECT 'OK';"

# Disk usage
df -h /dev/root

# Memory usage
free -h

# SSL certificate status
openssl x509 -in /etc/letsencrypt/live/steel-vault.com/fullchain.pem -noout -dates

# Recent backups
aws s3 ls s3://steelvault-bucket/backups/ --endpoint-url https://blr1.digitaloceanspaces.com --region blr1 | tail -5

# Recent cron jobs
grep "ssl-renewal\|db-backup" /var/log/syslog | tail -5
```

---

## Data Loss Prevention

### What We Learned (April 20, 2026)

⚠️ **CRITICAL INCIDENT:** The command `docker compose down -v` deleted the entire PostgreSQL database volume containing all production data. **There were NO backups.** This resulted in permanent data loss.

### Lessons Applied

1. **Automated Backups:** Now backing up database daily to DigitalOcean Spaces (offsite)
2. **Redundant Storage:** Backups stored both locally and in cloud
3. **Testing:** Backup/restore procedure tested and verified working
4. **Documentation:** This guide created to prevent knowledge loss
5. **Dangerous Commands:** Never use `docker compose down -v` in production

### Data Retention Strategy

```
Active Database (PostgreSQL)
    ↓ (daily 3 AM)
Local Backup (/tmp/db-backups/)
    ↓ (keep last 3)
Cloud Backup (s3://steelvault-bucket/backups/)
    ↓ (keep indefinitely, manual cleanup after 90 days)
```

### Never Do These Commands in Production

```bash
# ❌ DANGEROUS - Deletes database volume
docker compose down -v

# ❌ DANGEROUS - Deletes all containers
docker rm -f $(docker ps -a -q)

# ❌ DANGEROUS - Deletes all volumes
docker volume rm $(docker volume ls -q)

# ✅ SAFE - Stop containers without deleting data
docker compose stop

# ✅ SAFE - Stop and remove containers but keep volumes
docker compose down

# ✅ SAFE - Prune only unused resources
docker system prune --force
```

### Recovery Procedures

See "Backup & Restore Procedures" section above for complete instructions.

---

## Quick Reference

### Essential Commands

```bash
# Connect to droplet
ssh steelvault@<droplet_ip>
cd /opt/steel-vault

# View running containers
docker compose -f docker-compose.prod.yml ps

# View logs
docker logs steelvault_web -f
docker logs steelvault_db -f
docker logs steelvault_nginx -f

# Connect to database
PGPASSWORD=energy@star psql -h localhost -U postgres -d steelvault_prod

# Restart all services
docker compose -f docker-compose.prod.yml restart

# Pull latest code and restart
git pull origin main
docker compose -f docker-compose.prod.yml up -d

# Create manual backup
/usr/local/bin/backup-db.sh

# Check SSL certificate expiry
openssl x509 -in /etc/letsencrypt/live/steel-vault.com/fullchain.pem -noout -dates

# View recent logs
docker logs steelvault_web --tail 100
grep -r "ERROR\|CRITICAL" /opt/steel-vault/nginx/logs/error.log | tail -10
```

### Important Paths

```
/opt/steel-vault/                          # Application root
/opt/steel-vault/docker-compose.prod.yml   # Production configuration
/opt/steel-vault/.env.prod                 # Environment variables
/opt/steel-vault/nginx/nginx.conf          # Nginx configuration
/opt/steel-vault/nginx/ssl/certs/          # SSL certificates (Docker mount)
/opt/steel-vault/prisma/schema.prisma      # Database schema
/etc/letsencrypt/live/steel-vault.com/     # System SSL certificates
/usr/local/bin/backup-db.sh                # Backup script
/tmp/db-backups/                           # Local backup storage
```

### Important Credentials

**DO NOT SHARE** these credentials. Store separately in password manager:

```
Admin Email:        admin@steel-vault.com
Admin Password:     Tsd@sol1#
DB User:            postgres
DB Password:        energy@star
Spaces Access Key:  DO00XXXXXXXXXXXXXXXXX (see .env.prod)
Spaces Secret Key:  XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX (see .env.prod)
ZeptoMail API Key:  Zoho-enczapikey PHtE6r1...
GitHub PAT:         (for ghcr.io access)
```

---

## Document Changelog

| Date         | Version | Changes                                                                                            |
| ------------ | ------- | -------------------------------------------------------------------------------------------------- |
| Apr 20, 2026 | 1.0     | Initial complete production setup documentation created after data loss incident and full recovery |

---

**For questions or updates to this document, contact the development team.**
