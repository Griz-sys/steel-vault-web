#!/bin/bash

# Steel Vault Deployment Script
# This script helps deploy the Steel Vault application using Docker Compose

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Functions
log() {
    echo -e "${GREEN}[$(date +'%Y-%m-%d %H:%M:%S')] $1${NC}"
}

warn() {
    echo -e "${YELLOW}[$(date +'%Y-%m-%d %H:%M:%S')] WARNING: $1${NC}"
}

error() {
    echo -e "${RED}[$(date +'%Y-%m-%d %H:%M:%S')] ERROR: $1${NC}"
}

info() {
    echo -e "${BLUE}[$(date +'%Y-%m-%d %H:%M:%S')] INFO: $1${NC}"
}

# SSL Configuration
DOMAIN="steel-vault.com"
WWW_DOMAIN="www.steel-vault.com"
SSL_EMAIL="${SSL_EMAIL:-admin@steel-vault.com}"
CERT_PATH="./nginx/ssl/certbot/conf/live/$DOMAIN"
WEBROOT_PATH="./nginx/ssl/certbot/www"
STAGING="${SSL_STAGING:-0}"

# Check if certificates already exist and are valid
check_ssl_certificates() {
    if [ -f "$CERT_PATH/fullchain.pem" ] && [ -f "$CERT_PATH/privkey.pem" ]; then
        log "Existing SSL certificates found for $DOMAIN"
        
        # Check certificate expiry
        if command -v openssl &> /dev/null; then
            EXPIRY_DATE=$(openssl x509 -enddate -noout -in "$CERT_PATH/fullchain.pem" 2>/dev/null | cut -d= -f2)
            if [ ! -z "$EXPIRY_DATE" ]; then
                EXPIRY_EPOCH=$(date -d "$EXPIRY_DATE" +%s 2>/dev/null || echo "0")
                CURRENT_EPOCH=$(date +%s)
                DAYS_UNTIL_EXPIRY=$(( ($EXPIRY_EPOCH - $CURRENT_EPOCH) / 86400 ))
                
                if [ $DAYS_UNTIL_EXPIRY -gt 30 ]; then
                    log "Certificates are valid for $DAYS_UNTIL_EXPIRY more days. Skipping renewal."
                    return 0
                else
                    warn "Certificates expire in $DAYS_UNTIL_EXPIRY days. Will attempt renewal."
                    return 1
                fi
            fi
        fi
        
        # If we can't check expiry, assume certificates are valid
        log "SSL certificates found but cannot check expiry. Assuming valid."
        return 0
    else
        info "No existing SSL certificates found. Will obtain new certificates."
        return 1
    fi
}

# Create temporary self-signed certificates for initial nginx startup
create_temp_certificates() {
    log "Creating temporary self-signed certificates for initial setup..."
    
    mkdir -p "$CERT_PATH"
    
    if command -v openssl &> /dev/null; then
        openssl req -x509 -nodes -newkey rsa:2048 -days 1 \
            -keyout "$CERT_PATH/privkey.pem" \
            -out "$CERT_PATH/fullchain.pem" \
            -subj "/CN=$DOMAIN" 2>/dev/null || {
                warn "Failed to create temporary certificates. SSL setup will be skipped."
                return 1
            }
        
        # Create chain.pem for OCSP stapling
        cp "$CERT_PATH/fullchain.pem" "$CERT_PATH/chain.pem"
        
        log "Temporary certificates created"
        return 0
    else
        warn "OpenSSL not found. Cannot create temporary certificates."
        return 1
    fi
}

# Initialize SSL certificates
init_ssl_certificates() {
    log "Initializing SSL certificates..."
    
    # Create necessary directories
    mkdir -p "$WEBROOT_PATH"
    mkdir -p "$(dirname "$CERT_PATH")"
    
    # Check if we need to obtain or renew certificates
    if ! check_ssl_certificates; then
        # If no valid certificates exist, create temporary ones
        if [ ! -f "$CERT_PATH/fullchain.pem" ]; then
            create_temp_certificates || {
                warn "SSL setup failed. Continuing without SSL."
                return 1
            }
        fi
    fi
    
    log "SSL certificate initialization completed"
    return 0
}

# Obtain real SSL certificates from Let's Encrypt
obtain_ssl_certificates() {
    log "Obtaining SSL certificates from Let's Encrypt..."
    
    # Prepare certbot arguments
    local CERTBOT_ARGS="certonly --webroot --webroot-path=/var/www/certbot --email $SSL_EMAIL --agree-tos --no-eff-email"
    
    if [ "$STAGING" = "1" ]; then
        CERTBOT_ARGS="$CERTBOT_ARGS --staging"
        warn "Using Let's Encrypt staging environment"
    fi
    
    # Add domains
    CERTBOT_ARGS="$CERTBOT_ARGS -d $DOMAIN -d $WWW_DOMAIN"
    
    # Run certbot via Docker
    if docker-compose -f docker-compose.prod.yml run --rm certbot $CERTBOT_ARGS; then
        log "SSL certificates obtained successfully"
        
        # Reload nginx to use new certificates
        docker-compose -f docker-compose.prod.yml exec nginx nginx -s reload || warn "Failed to reload nginx"
        
        return 0
    else
        error "Failed to obtain SSL certificates"
        return 1
    fi
}

# Check if Docker and Docker Compose are installed
check_dependencies() {
    log "Checking dependencies..."
    
    if ! command -v docker &> /dev/null; then
        error "Docker is not installed. Please install Docker first."
        exit 1
    fi
    
    if ! command -v docker-compose &> /dev/null && ! docker compose version &> /dev/null; then
        error "Docker Compose is not installed. Please install Docker Compose first."
        exit 1
    fi
    
    log "Dependencies check passed!"
}

# Check if environment file exists
check_environment() {
    log "Checking environment configuration..."
    
    if [ ! -f ".env.prod" ]; then
        warn "Production environment file (.env.prod) not found."
        if [ -f ".env.prod.template" ]; then
            info "Creating .env.prod from template..."
            cp .env.prod.template .env.prod
            warn "Please edit .env.prod with your actual values before proceeding."
            exit 1
        else
            error "No environment template found. Please create .env.prod manually."
            exit 1
        fi
    fi
    
    # Load environment variables for SSL configuration
    set -a
    source .env.prod
    set +a
    
    # Override SSL settings if environment variables are set
    DOMAIN="${SSL_DOMAIN:-$DOMAIN}"
    SSL_EMAIL="${SSL_EMAIL:-$SSL_EMAIL}"
    STAGING="${SSL_STAGING:-$STAGING}"
    
    log "Environment configuration check passed!"
}

# Check if GCS credentials file exists
check_gcs_credentials() {
    log "Checking GCS credentials..."
    
    if [ ! -f "gcs-credentials.json" ]; then
        warn "GCS credentials file (gcs-credentials.json) not found."
        warn "Please place your Google Cloud Service Account credentials file as 'gcs-credentials.json'"
        exit 1
    fi
    
    log "GCS credentials check passed!"
}

# Pull latest images
pull_images() {
    log "Pulling latest Docker images..."
    docker-compose -f docker-compose.prod.yml pull
    log "Images pulled successfully!"
}

# Run database migrations
run_migrations() {
    log "Running database migrations..."
    
    # Start only the database first
    docker-compose -f docker-compose.prod.yml up -d db
    
    # Wait for database to be ready
    info "Waiting for database to be ready..."
    sleep 10
    
    # Run migrations using the web container
    docker-compose -f docker-compose.prod.yml run --rm web npx prisma migrate deploy
    
    log "Database migrations completed!"
}

# Start all services
start_services() {
    log "Starting all services..."
    
    # Initialize SSL certificates first
    init_ssl_certificates
    
    # Start services with nginx and ssl profiles
    docker-compose -f docker-compose.prod.yml --profile nginx --profile ssl up -d
    
    # Wait for services to be ready
    sleep 10
    
    # Try to obtain real SSL certificates if we have temporary ones
    if [ -f "$CERT_PATH/fullchain.pem" ] && [ -f "/tmp/need_real_certificates" ] || [ ! -s "$CERT_PATH/fullchain.pem" ]; then
        info "Attempting to obtain real SSL certificates..."
        if obtain_ssl_certificates; then
            rm -f /tmp/need_real_certificates
        else
            warn "Failed to obtain SSL certificates. Continuing with temporary certificates."
        fi
    fi
    
    log "All services started!"
}

# Check service health
check_health() {
    log "Checking service health..."
    
    # Wait a bit for services to start
    sleep 30
    
    # Check web service health
    if curl -f http://localhost:3000/api/health > /dev/null 2>&1; then
        log "Web service is healthy!"
    else
        warn "Web service health check failed. Check logs with: docker-compose -f docker-compose.prod.yml logs web"
    fi
    
    # Check database
    if docker-compose -f docker-compose.prod.yml exec -T db pg_isready -U postgres > /dev/null 2>&1; then
        log "Database is healthy!"
    else
        warn "Database health check failed. Check logs with: docker-compose -f docker-compose.prod.yml logs db"
    fi
}

# Show service status
show_status() {
    log "Service status:"
    docker-compose -f docker-compose.prod.yml ps
    
    echo ""
    info "Service URLs:"
    echo "  - Web Application: http://localhost:3000"
    echo "  - With Nginx (HTTP): http://localhost"
    if [ -f "$CERT_PATH/fullchain.pem" ]; then
        echo "  - With Nginx (HTTPS): https://$DOMAIN"
    fi
    echo ""
    info "Management commands:"
    echo "  - View logs: docker-compose -f docker-compose.prod.yml logs -f [service]"
    echo "  - Stop services: docker-compose -f docker-compose.prod.yml down"
    echo "  - Update services: $0 update"
    echo "  - Renew SSL: $0 renew-ssl"
}

# Update deployment
update_deployment() {
    log "Updating deployment..."
    
    # Pull latest images
    pull_images
    
    # Recreate containers with new images
    docker-compose -f docker-compose.prod.yml up -d --force-recreate
    
    # Run any pending migrations
    run_migrations
    
    # Check health
    check_health
    
    log "Deployment updated successfully!"
}

# Backup database
backup_database() {
    log "Creating database backup..."
    
    BACKUP_FILE="backup_$(date +%Y%m%d_%H%M%S).sql"
    
    docker-compose -f docker-compose.prod.yml exec -T db pg_dump -U postgres steelvault_prod > "./backups/$BACKUP_FILE"
    
    log "Database backup created: ./backups/$BACKUP_FILE"
}

# Main deployment function
deploy() {
    log "Starting Steel Vault deployment..."
    
    check_dependencies
    check_environment
    check_gcs_credentials
    
    # Create backups directory if it doesn't exist
    mkdir -p backups
    
    # If services are running, create a backup first
    if docker-compose -f docker-compose.prod.yml ps -q | grep -q .; then
        info "Existing deployment detected. Creating backup..."
        backup_database || warn "Backup failed, continuing with deployment..."
    fi
    
    pull_images
    run_migrations
    start_services
    check_health
    show_status
    
    log "Steel Vault deployment completed successfully!"
}

# Renew SSL certificates
renew_ssl_certificates() {
    log "Renewing SSL certificates..."
    
    if docker-compose -f docker-compose.prod.yml run --rm certbot certbot renew --webroot --webroot-path=/var/www/certbot; then
        log "SSL certificates renewed successfully"
        
        # Reload nginx to use renewed certificates
        docker-compose -f docker-compose.prod.yml exec nginx nginx -s reload || warn "Failed to reload nginx"
        
        return 0
    else
        warn "Certificate renewal failed or not needed"
        return 1
    fi
}

# Force obtain new SSL certificates
force_ssl_certificates() {
    log "Force obtaining new SSL certificates..."
    
    # Remove existing certificates
    rm -rf "$CERT_PATH"
    
    # Create temporary certificates
    create_temp_certificates
    
    # Restart nginx with temporary certificates
    docker-compose -f docker-compose.prod.yml restart nginx
    
    # Wait for nginx to start
    sleep 5
    
    # Obtain new certificates
    obtain_ssl_certificates
}

# Script usage
usage() {
    echo "Usage: $0 [command]"
    echo ""
    echo "Commands:"
    echo "  deploy     - Full deployment (default)"
    echo "  update     - Update existing deployment"
    echo "  status     - Show service status"
    echo "  backup     - Create database backup"
    echo "  logs       - Show logs for all services"
    echo "  stop       - Stop all services"
    echo "  restart    - Restart all services"
    echo "  renew-ssl  - Renew SSL certificates"
    echo "  force-ssl  - Force obtain new SSL certificates"
    echo "  help       - Show this help message"
}

# Parse command line arguments
case "${1:-deploy}" in
    deploy)
        deploy
        ;;
    update)
        update_deployment
        ;;
    status)
        show_status
        ;;
    backup)
        backup_database
        ;;
    logs)
        docker-compose -f docker-compose.prod.yml logs -f
        ;;
    stop)
        log "Stopping all services..."
        docker-compose -f docker-compose.prod.yml down
        log "All services stopped!"
        ;;
    restart)
        log "Restarting all services..."
        docker-compose -f docker-compose.prod.yml restart
        log "All services restarted!"
        ;;
    renew-ssl)
        renew_ssl_certificates
        ;;
    force-ssl)
        force_ssl_certificates
        ;;
    help)
        usage
        ;;
    *)
        error "Unknown command: $1"
        usage
        exit 1
        ;;
esac