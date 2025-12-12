# Steel Vault Deployment

This document summarizes how Steel Vault is deployed, what the deployment automation does, and includes an improved architecture diagram for the production deployment pattern.

## Quick Start

Prerequisites:

- Ensure `.env.prod` exists with all required variables (see template `.env.prod.template`)
- DigitalOcean account with API access and a valid `DO_TOKEN`
- Domain name pointing to your server's public IP (A record)

Run the installer on your local machine (it will provision infra and push files to the server):

```bash
./install.sh
```

This performs:

- Install and validate required CLI tools (Terraform, doctl)
- Provision infrastructure via Terraform
- Copy application files to the server
- Start Docker Compose stack (db, web, workers, nginx)
- Generate TLS certificates and configure nginx
- Verify service health

## What Gets Deployed

Infrastructure (Terraform):

- DigitalOcean Droplet (Ubuntu + Docker)
- Firewall rules (SSH, HTTP, HTTPS)
- Spaces Bucket for object storage
- SSH key provisioning

Application (Docker Compose):

- PostgreSQL database
- Next.js web application
- Background workers
- Nginx reverse proxy (SSL termination)
- Certbot (for certificate generation and renewal)

## Key Files

- `install.sh` — orchestrates provisioning and deployment
- `.env.prod.template` — environment variables template
- `docker-compose.prod.yml` — production Docker Compose configuration
- `nginx/` — nginx configs and SSL mount points
- `scripts/setup-ssl.sh` — helper to generate Let's Encrypt certificates
- `scripts/deploy-server.sh` — server-side deployment helper

## Environment Variables

Fill `.env.prod` from `.env.prod.template`. Required items include:

```bash
DO_TOKEN=your_digitalocean_token
DO_REGION=blr1
DO_BUCKET=steelvault-bucket

DB_USER=postgres
DB_PASSWORD=your_db_password
DB_NAME=steelvault_prod
DB_PORT=5432

POSTGRES_PASSWORD=your_db_password
POSTGRES_USER=postgres
POSTGRES_DB=steelvault_prod

DATABASE_URL="postgresql://${DB_USER}:${DB_PASSWORD}@db:${DB_PORT}/${DB_NAME}?schema=public"

NEXTAUTH_SECRET=your_nextauth_secret
NEXTAUTH_URL=https://steel-vault.com

WEB_IMAGE=ghcr.io/adimis-ai/steel-vault/web:latest
WORKER_IMAGE=ghcr.io/adimis-ai/steel-vault/worker:latest

SSL_DOMAIN=steel-vault.com
SSL_EMAIL=admin@steel-vault.com
```

## Troubleshooting Checklist

- Ensure `DO_TOKEN` is valid and has required permissions
- Verify domain A record points to the droplet IP
- Ensure ports `80` and `443` are open in firewall
- Check container logs on server: `docker-compose -f /opt/steel-vault/docker-compose.prod.yml logs`
- Check nginx logs: `docker logs steelvault_nginx` and files in `nginx_logs` volume

## Deployment Flow (high level)

1. `install.sh` validates environment and prerequisites
2. Terraform provisions droplet, DNS and Spaces
3. Installer copies application files to `/opt/steel-vault` on the server
4. Docker Compose pulls images and starts `db` service first
5. Web and worker services start, then `nginx` (profile `nginx`)
6. SSL certificate generation (certbot) — certificates copied to `nginx/ssl` location
7. Nginx configured to terminate TLS and reverse-proxy to the `web` container
8. Health checks verify services are running

## Architecture Diagram (production)

```mermaid
flowchart LR
    subgraph Internet
        User[Users / Clients]
    end

    subgraph DO[DigitalOcean]
        direction TB
        LoadBalancer[Optional LB]
        Droplet[Droplet (Ubuntu)]
        Spaces[Spaces (Object Storage)]
    end

    User -->|HTTPS| Droplet
    Droplet -->|Reads/Writes| Spaces

    subgraph HostDocker[Docker Host on Droplet]
        direction TB
        Nginx[Nginx (SSL termination)]
        Web[Next.js App]
        Worker[Background Workers]
        DB[PostgreSQL]
        Certbot[Certbot (cron/renew)]
        Volumes[(Volumes: db_data, app_uploads, nginx_logs)]
    end

    Droplet --> HostDocker
    HostDocker --> Volumes
    Nginx --> Web
    Nginx -->|HTTP| Certbot
    Web --> DB
    Worker --> DB
    Web -->|uploads| Spaces
    Worker -->|uploads| Spaces

    classDef infra fill:#f9f,stroke:#333,stroke-width:1px;
    class Droplet,Spaces,LoadBalancer infra;

    classDef services fill:#fffbcc,stroke:#333,stroke-width:1px;
    class Nginx,Web,Worker,DB,Certbot services;
```

## Post Deployment (recommendations)

- Rotate secrets and update `.env.prod` with strong passwords
- Add monitoring (Prometheus/Grafana or a hosted solution)
- Add log aggregation (ELK/Datadog) for production observability
- Create scheduled backups for database and storage
- Configure automatic certificate renewal and monitor expiry

## Appendix: Commands (server)

```bash
# View all containers
docker ps -a

# View nginx logs
docker logs steelvault_nginx --since 1h

# Tail web logs
docker-compose -f /opt/steel-vault/docker-compose.prod.yml logs -f web

# Restart nginx
docker-compose -f /opt/steel-vault/docker-compose.prod.yml --profile nginx restart nginx
```

If you'd like, I can also generate a PNG/SVG of the Mermaid diagram and add it to the repo, or update Terraform files next to ensure the `install.sh` behavior is guaranteed from provisioning time.
