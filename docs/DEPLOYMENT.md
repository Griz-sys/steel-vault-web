# Steel Vault Deployment Scripts

This directory contains automated deployment scripts for the Steel Vault application.

## Quick Start

### Prerequisites

1. **Environment File**: Ensure `.env.prod` exists with all required variables
2. **DigitalOcean Account**: You need a DigitalOcean account with API access
3. **Domain**: A domain name pointing to DigitalOcean nameservers (if using custom domain)

### Complete Deployment

Simply run the install script:

```bash
./install.sh
```

This script will:
- ✅ Install all dependencies (Terraform, doctl)
- ✅ Validate environment variables
- ✅ Generate SSH keys if needed
- ✅ Plan and apply Terraform infrastructure
- ✅ Deploy the application via Docker Compose
- ✅ Set up SSL certificates
- ✅ Verify the deployment

### Complete Cleanup

To remove all resources:

```bash
./uninstall.sh
```

## What Gets Deployed

### Infrastructure (via Terraform)
- **DigitalOcean Droplet**: Ubuntu server with Docker
- **Block Storage Volume**: Persistent data storage
- **VPC**: Isolated network for security
- **Firewall**: HTTP, HTTPS, and SSH access rules
- **Domain & DNS**: A records for your domain
- **Spaces Bucket**: Object storage for files
- **SSH Key**: For server access

### Application Stack (via Docker Compose)
- **PostgreSQL Database**: Main application database
- **Next.js Web App**: Frontend and API
- **Background Workers**: Job processing
- **Nginx**: Reverse proxy and SSL termination
- **Certbot**: Automatic SSL certificate management

## Environment Variables

Required variables in `.env.prod`:

```bash
# DigitalOcean
DO_TOKEN=your_digitalocean_token
DO_REGION=blr1
DO_BUCKET=steelvault-bucket
DO_ACCESS_KEY=your_spaces_access_key
DO_SECRET_KEY=your_spaces_secret_key

# Database
DATABASE_URL=postgresql://postgres:password@db:5432/steelvault_prod
DB_USER=postgres
DB_PASSWORD=your_db_password
DB_NAME=steelvault_prod

# Application
NEXTAUTH_SECRET=your_nextauth_secret
NEXTAUTH_URL=https://your-domain.com
WEB_IMAGE=ghcr.io/Acubeai/steel-vault-v1/web:latest
WORKER_IMAGE=ghcr.io/Acubeai/steel-vault-v1/worker:latest

# SSL
SSL_DOMAIN=your-domain.com
SSL_EMAIL=admin@your-domain.com

# Admin Account
BUILTIN_ADMIN_EMAIL=admin@sol.com
BUILTIN_ADMIN_PASSWORD=admin
BUILTIN_ADMIN_NAME=Admin
```

## Custom Configuration

### Custom SSH Key
```bash
export SSH_KEY_PATH=/path/to/your/private/key
export SSH_PUB_KEY_PATH=/path/to/your/public/key
./install.sh
```

### Custom Domain
```bash
export DOMAIN=your-domain.com
./install.sh
```

### Different Region
Update `DO_REGION` in `.env.prod` before running the script.

## Troubleshooting

### Script Fails
- Check that all environment variables are set correctly
- Ensure your DigitalOcean token has full access
- Verify your domain nameservers point to DigitalOcean

### SSL Issues
- DNS propagation can take up to 24 hours
- Let's Encrypt has rate limits - wait before retrying
- Check firewall settings allow HTTP/HTTPS traffic

### Application Issues
- SSH to server: `ssh -i ~/.ssh/id_rsa root@SERVER_IP`
- Check logs: `docker-compose -f /opt/steel-vault/docker-compose.prod.yml logs`
- Restart services: `docker-compose -f /opt/steel-vault/docker-compose.prod.yml restart`

### Database Issues
- Access database: `docker-compose exec db psql -U postgres -d steelvault_prod`
- Run migrations: `docker-compose run web npx prisma migrate deploy`
- Reset database: `docker-compose run web npx prisma migrate reset`

## Manual Steps After Deployment

1. **Test Application**: Visit your domain and test all features
2. **Configure Monitoring**: Set up monitoring and alerting
3. **Backup Strategy**: Configure automated backups
4. **Security Review**: Review and harden security settings
5. **Performance Tuning**: Optimize based on usage patterns

## Architecture Overview

```
┌─────────────────┐    ┌──────────────────┐    ┌─────────────────┐
│   Users/Web     │────│   DigitalOcean   │────│  Spaces Bucket  │
│                 │    │    Droplet       │    │  (File Storage) │
└─────────────────┘    └──────────────────┘    └─────────────────┘
                              │
                              │
                    ┌─────────▼─────────┐
                    │      Docker       │
                    │   ┌─────────────┐ │
                    │   │    Nginx    │ │
                    │   │  (SSL/Proxy)│ │
                    │   └─────────────┘ │
                    │   ┌─────────────┐ │
                    │   │  Next.js    │ │
                    │   │    App      │ │
                    │   └─────────────┘ │
                    │   ┌─────────────┐ │
                    │   │  Workers    │ │
                    │   └─────────────┘ │
                    │   ┌─────────────┐ │
                    │   │ PostgreSQL  │ │
                    │   │  Database   │ │
                    │   └─────────────┘ │
                    └───────────────────┘
```

## Support

For issues with deployment:
1. Check the logs in `/var/log/steel-vault-deployment.log` on the server
2. Review Terraform state: `cd terraform/digitalocean && terraform show`
3. Check application logs: `docker-compose logs` in `/opt/steel-vault`

## Security Notes

- Change default admin credentials after first login
- Regularly update Docker images
- Monitor access logs and set up fail2ban
- Keep SSH keys secure and rotate regularly
- Enable database backups and test restore procedures