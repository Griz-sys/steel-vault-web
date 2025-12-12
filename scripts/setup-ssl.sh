#!/bin/bash

# SSL Certificate Setup Script for Steel Vault
# This script generates Let's Encrypt certificates and sets up auto-renewal

set -e

# Configuration
DOMAIN="steel-vault.com"
EMAIL="admin@steel-vault.com"
WEBROOT_PATH="/var/www/certbot"
CERT_PATH="/etc/letsencrypt/live/${DOMAIN}"
NGINX_CONTAINER="steelvault_nginx"
CERTBOT_CONTAINER="steelvault_certbot"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${GREEN}Steel Vault SSL Certificate Setup${NC}"
echo "=================================="

# Function to check if certificates exist
check_certificates() {
    if [ -f "${CERT_PATH}/fullchain.pem" ] && [ -f "${CERT_PATH}/privkey.pem" ]; then
        echo -e "${GREEN}✓ Certificates already exist at ${CERT_PATH}${NC}"
        
        # Check expiration
        EXPIRY=$(openssl x509 -enddate -noout -in "${CERT_PATH}/fullchain.pem" 2>/dev/null | cut -d= -f2)
        if [ $? -eq 0 ]; then
            echo -e "${YELLOW}Certificate expires: ${EXPIRY}${NC}"
        fi
        return 0
    else
        echo -e "${YELLOW}No certificates found. Will generate new ones.${NC}"
        return 1
    fi
}

# Function to create necessary directories
create_directories() {
    echo "Creating necessary directories..."
    sudo mkdir -p /etc/letsencrypt
    sudo mkdir -p /var/www/certbot
    sudo mkdir -p ./nginx/ssl/certbot/{conf,www}
    
    # Set proper permissions
    sudo chmod 755 /var/www/certbot
    sudo chmod 755 ./nginx/ssl/certbot/www
}

# Function to generate certificates
generate_certificates() {
    echo -e "${YELLOW}Generating Let's Encrypt certificates...${NC}"
    
    # First, start nginx without SSL to handle ACME challenge
    echo "Starting nginx in HTTP-only mode for ACME challenge..."
    docker-compose -f docker-compose.prod.yml --profile nginx up -d nginx
    
    # Wait for nginx to be ready
    echo "Waiting for nginx to be ready..."
    sleep 10
    
    # Generate certificate using certbot
    echo "Running certbot to generate certificate..."
    docker run --rm \
        -v ./nginx/ssl/certbot/conf:/etc/letsencrypt \
        -v ./nginx/ssl/certbot/www:/var/www/certbot \
        -v /var/www/certbot:/var/www/certbot \
        certbot/certbot \
        certonly \
        --webroot \
        --webroot-path=/var/www/certbot \
        --email ${EMAIL} \
        --agree-tos \
        --no-eff-email \
        --force-renewal \
        -d ${DOMAIN} \
        -d www.${DOMAIN}
    
    # Copy certificates to system location
    echo "Copying certificates to system location..."
    sudo mkdir -p /etc/letsencrypt/live/${DOMAIN}
    sudo cp ./nginx/ssl/certbot/conf/live/${DOMAIN}/* /etc/letsencrypt/live/${DOMAIN}/
    
    # Set proper permissions
    sudo chmod 600 /etc/letsencrypt/live/${DOMAIN}/privkey.pem
    sudo chmod 644 /etc/letsencrypt/live/${DOMAIN}/fullchain.pem
    sudo chmod 644 /etc/letsencrypt/live/${DOMAIN}/chain.pem
    
    echo -e "${GREEN}✓ Certificates generated successfully!${NC}"
}

# Function to setup auto-renewal
setup_auto_renewal() {
    echo -e "${YELLOW}Setting up automatic certificate renewal...${NC}"
    
    # Create renewal script
    cat > ./scripts/renew-ssl.sh << 'EOF'
#!/bin/bash

# Certificate renewal script
echo "$(date): Starting certificate renewal check..."

# Run certbot renew
docker run --rm \
    -v ./nginx/ssl/certbot/conf:/etc/letsencrypt \
    -v ./nginx/ssl/certbot/www:/var/www/certbot \
    -v /var/www/certbot:/var/www/certbot \
    certbot/certbot renew --quiet

# Copy renewed certificates
if [ -f ./nginx/ssl/certbot/conf/live/steel-vault.com/fullchain.pem ]; then
    sudo cp ./nginx/ssl/certbot/conf/live/steel-vault.com/* /etc/letsencrypt/live/steel-vault.com/
    
    # Reload nginx
    docker exec steelvault_nginx nginx -s reload
    echo "$(date): Certificate renewed and nginx reloaded"
else
    echo "$(date): No certificate renewal needed"
fi
EOF

    chmod +x ./scripts/renew-ssl.sh
    
    echo -e "${GREEN}✓ Auto-renewal script created at ./scripts/renew-ssl.sh${NC}"
    echo -e "${YELLOW}To set up automatic renewal, add this to your crontab:${NC}"
    echo "0 12 * * * cd $(pwd) && ./scripts/renew-ssl.sh >> /var/log/letsencrypt-renewal.log 2>&1"
}

# Function to restart services with SSL
restart_with_ssl() {
    echo -e "${YELLOW}Restarting services with SSL enabled...${NC}"
    
    # Stop current containers
    docker-compose -f docker-compose.prod.yml down
    
    # Start all services including nginx with SSL
    docker-compose -f docker-compose.prod.yml --profile nginx up -d
    
    echo -e "${GREEN}✓ Services restarted with SSL!${NC}"
}

# Function to test SSL setup
test_ssl() {
    echo -e "${YELLOW}Testing SSL setup...${NC}"
    
    # Wait for services to be ready
    sleep 15
    
    # Test HTTP redirect
    echo "Testing HTTP to HTTPS redirect..."
    HTTP_RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" -L "http://${DOMAIN}" || echo "000")
    
    if [ "$HTTP_RESPONSE" = "200" ]; then
        echo -e "${GREEN}✓ HTTP redirect working${NC}"
    else
        echo -e "${YELLOW}⚠ HTTP response: ${HTTP_RESPONSE}${NC}"
    fi
    
    # Test HTTPS
    echo "Testing HTTPS connection..."
    HTTPS_RESPONSE=$(curl -s -o /dev/null -w "%{http_code}" "https://${DOMAIN}" || echo "000")
    
    if [ "$HTTPS_RESPONSE" = "200" ]; then
        echo -e "${GREEN}✓ HTTPS working perfectly!${NC}"
        echo -e "${GREEN}Your site is now accessible at: https://${DOMAIN}${NC}"
    else
        echo -e "${RED}✗ HTTPS not working (${HTTPS_RESPONSE}). Check logs.${NC}"
    fi
}

# Main execution
main() {
    echo "Checking current certificate status..."
    
    if check_certificates; then
        read -p "Certificates exist. Force regenerate? (y/N): " -n 1 -r
        echo
        if [[ ! $REPLY =~ ^[Yy]$ ]]; then
            echo -e "${GREEN}Using existing certificates. Setting up renewal...${NC}"
            setup_auto_renewal
            restart_with_ssl
            test_ssl
            exit 0
        fi
    fi
    
    echo -e "\n${YELLOW}Starting fresh certificate generation...${NC}"
    
    create_directories
    generate_certificates
    setup_auto_renewal
    restart_with_ssl
    test_ssl
    
    echo -e "\n${GREEN}SSL setup complete!${NC}"
    echo -e "Certificates saved in: ${CERT_PATH}"
    echo -e "Auto-renewal script: ./scripts/renew-ssl.sh"
    echo -e "Add the cron job mentioned above for automatic renewal."
}

# Run main function
main "$@"