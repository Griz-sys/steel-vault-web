# Steel Vault – Production Deployment Guide

This document describes the **clean, repeatable, and secure production deployment process** for the Steel Vault application. It is written so **any developer** can understand what is deployed, why it is done this way, and how to safely update or recover the system.

---

## 0. Scope & Assumptions

- Platform: **DigitalOcean Droplet (Ubuntu 24.04 LTS)**
- App stack:

  - **Next.js (standalone production build)**
  - **Node.js**
  - **PostgreSQL (local to droplet)**
  - **Prisma ORM**
  - **PM2** (process manager)
  - **Nginx** (reverse proxy)

- Storage:

  - **AWS S3** for file storage (replaced GCS)

- Security:

  - SSH key–only access
  - UFW firewall
  - Fail2Ban

This guide assumes a **fresh droplet** with no prior data.

---

## 1. Droplet Creation (Critical)

### 1.1 Create Droplet

- Ubuntu **24.04 LTS**
- Minimum: **2 vCPU / 4 GB RAM**
- Region close to users
- **Add SSH key at creation time** (mandatory)

❗ Never enable password-based SSH in production.

---

## 2. Initial Server Hardening (SSH Session)

All commands below are run **inside the droplet via SSH**.

### 2.1 Create Non-root User

```bash
adduser steelvault
usermod -aG sudo steelvault
```

Logout and login as the new user.

---

### 2.2 Firewall (UFW)

```bash
sudo apt update
sudo apt install -y ufw

sudo ufw default deny incoming
sudo ufw default allow outgoing

sudo ufw allow OpenSSH
sudo ufw allow 80
sudo ufw allow 443

sudo ufw enable
sudo ufw status
```

---

### 2.3 Fail2Ban

```bash
sudo apt install -y fail2ban
sudo systemctl enable fail2ban
sudo systemctl start fail2ban
sudo fail2ban-client status
```

Protects against brute-force SSH attacks.

---

## 3. System Dependencies

```bash
sudo apt install -y \
  nginx \
  git \
  curl \
  build-essential
```

### Node.js (LTS)

```bash
curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
sudo apt install -y nodejs
node -v
npm -v
```

### PM2

```bash
sudo npm install -g pm2
```

---

## 4. PostgreSQL Setup

```bash
sudo apt install -y postgresql postgresql-contrib
```

### 4.1 Create DB & User

```bash
sudo -u postgres psql
```

```sql
CREATE DATABASE steelvault_prod;
CREATE USER steelvault_user WITH PASSWORD 'STRONG_PASSWORD';
GRANT ALL PRIVILEGES ON DATABASE steelvault_prod TO steelvault_user;
\c steelvault_prod
ALTER SCHEMA public OWNER TO steelvault_user;
GRANT ALL ON SCHEMA public TO steelvault_user;
```

---

## 5. Application Deployment

### 5.1 Clone Repo

```bash
cd ~
git clone https://github.com/Griz-sys/steel-vault.git
cd steel-vault
git checkout deployment
```

---

### 5.2 Environment Variables

```bash
nano .env
chmod 600 .env
```

Includes:

- DATABASE_URL
- NEXTAUTH_SECRET
- AWS_ACCESS_KEY_ID
- AWS_SECRET_ACCESS_KEY
- AWS_REGION
- AWS_S3_BUCKET

❗ Never commit `.env`.

---

### 5.3 Install & Build

```bash
npm install
npx prisma generate
npx prisma db push
npm run build
```

---

## 6. Next.js Standalone Fix (CRITICAL)

Next.js standalone **does not auto-serve static files**.

### 6.1 Copy Static Assets

```bash
mkdir -p .next/standalone/.next
cp -r .next/static .next/standalone/.next/

mkdir -p .next/standalone/public
cp -r public/* .next/standalone/public/
```

Without this step, `_next/static/*`, images, fonts, and CSS will 404.

---

## 7. Start App with PM2

```bash
pm2 start .next/standalone/server.js --name steel-vault
pm2 save
pm2 startup
```

Verify:

```bash
pm2 status
```

---

## 8. Nginx Reverse Proxy

### 8.1 Config

```bash
sudo rm /etc/nginx/sites-enabled/default
sudo nano /etc/nginx/sites-available/steel-vault
```

```nginx
server {
    listen 80;
    server_name steel-vault.com www.steel-vault.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/steel-vault /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

---

## 9. HTTPS (Certbot)

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d steel-vault.com -d www.steel-vault.com
```

Auto-renew enabled by default.

---

## 10. Database Seeding (Optional)

⚠️ **ONLY FOR FRESH / DEMO DATABASES**

```bash
npm run seed
pm2 restart steel-vault --update-env
```

Never seed live production data.

---

## 11. Updating Production Code (Standard Workflow)

```bash
cd ~/steel-vault
git pull origin deployment
npm install
npm run build

# re-copy assets
cp -r .next/static .next/standalone/.next/
cp -r public/* .next/standalone/public/

pm2 restart steel-vault --update-env
pm2 save
```

---

## 12. Security Lessons Learned (IMPORTANT)

- **Never reuse compromised droplets**
- If DigitalOcean flags outbound DDoS → **destroy droplet immediately**
- Rebuild from scratch (this guide)
- Never expose build tools publicly
- Never run random scripts as root

---

## 13. Health Checks

```bash
pm2 status
sudo ufw status
sudo fail2ban-client status
curl -I http://localhost:3000
curl -I https://steel-vault.com
```

---

## 14. Final Notes

This setup is:

- Secure
- Reproducible
- Production-safe
- Auditable

Any deviation from this guide **must be documented**.

---

**Owner:** Steel Vault Engineering
**Last Updated:** Jan 2026
