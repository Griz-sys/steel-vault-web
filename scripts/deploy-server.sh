#!/bin/bash

# Server-side deployment script
# This script runs on the DigitalOcean droplet to deploy Steel Vault

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log() {
    echo -e "${GREEN}[$(date +'%Y-%m-%d %H:%M:%S')] ✅ $1${NC}"
}

warn() {
    echo -e "${YELLOW}[$(date +'%Y-%m-%d %H:%M:%S')] ⚠️  WARNING: $1${NC}"
}

error() {
    echo -e "${RED}[$(date +'%Y-%m-%d %H:%M:%S')] ❌ ERROR: $1${NC}"
    exit 1
}

info() {
    echo -e "${YELLOW}[$(date +'%Y-%m-%d %H:%M:%S')] ℹ️  INFO: $1${NC}"
}

# Change to project directory
cd /opt/steel-vault

log "Starting Steel Vault deployment..."

# Check if .env.prod file exists and has required variables
if [ ! -f ".env.prod" ]; then
    error ".env.prod file not found. Deployment cannot proceed."
fi

# Ensure PostgreSQL environment variables are set
info "Checking PostgreSQL environment variables..."
if ! grep -q "POSTGRES_PASSWORD=" .env.prod; then
    echo "POSTGRES_PASSWORD=postgres" >> .env.prod
    log "Added POSTGRES_PASSWORD to .env.prod"
fi

if ! grep -q "POSTGRES_USER=" .env.prod; then
    echo "POSTGRES_USER=postgres" >> .env.prod
    log "Added POSTGRES_USER to .env.prod"
fi

if ! grep -q "POSTGRES_DB=" .env.prod; then
    echo "POSTGRES_DB=steelvault_prod" >> .env.prod
    log "Added POSTGRES_DB to .env.prod"
fi

# Pull latest images
info "Pulling latest Docker images..."
docker-compose -f docker-compose.prod.yml pull || warn "Failed to pull some images, continuing..."

# Stop existing containers
info "Stopping existing containers..."
docker-compose -f docker-compose.prod.yml down || warn "No existing containers to stop"

# Start database first
info "Starting database service..."
docker-compose -f docker-compose.prod.yml up -d db

# Wait for database to be ready
info "Waiting for database to be ready..."
for i in {1..30}; do
    if docker-compose -f docker-compose.prod.yml exec -T db pg_isready -U postgres >/dev/null 2>&1; then
        log "Database is ready"
        break
    fi
    echo "Waiting for database... ($i/30)"
    sleep 10
done

# Start web and worker services
info "Starting web and worker services..."
docker-compose -f docker-compose.prod.yml up -d web worker

# Start nginx
info "Starting nginx service..."
docker-compose -f docker-compose.prod.yml --profile nginx up -d nginx

# Wait for services to stabilize
info "Waiting for services to stabilize..."
sleep 30

# Check service status
info "Checking service status..."
if docker-compose -f docker-compose.prod.yml ps | grep -q "Up"; then
    log "Deployment successful!"
    
    # Show running services
    docker-compose -f docker-compose.prod.yml ps
    
    # Test local connectivity
    if curl -f --connect-timeout 10 http://localhost:80 >/dev/null 2>&1; then
        log "Application is responding on HTTP"
    else
        warn "Application not responding on HTTP port 80"
    fi
    
    log "Steel Vault deployment completed successfully!"
else
    error "Deployment failed! Some services are not running properly."
fi