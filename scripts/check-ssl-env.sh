#!/bin/bash

# SSL Environment Check Script
# This script checks if the environment is ready for SSL certificate generation

set -e

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

DOMAIN="steel-vault.com"

echo -e "${GREEN}SSL Environment Check${NC}"
echo "===================="

# Check if domain points to this server
echo "Checking DNS configuration..."
DOMAIN_IP=$(dig +short ${DOMAIN} | tail -n1)
SERVER_IP=$(curl -s ifconfig.me || curl -s ipinfo.io/ip)

echo "Domain ${DOMAIN} resolves to: ${DOMAIN_IP}"
echo "Server IP: ${SERVER_IP}"

if [ "$DOMAIN_IP" = "$SERVER_IP" ]; then
    echo -e "${GREEN}✓ DNS is correctly configured${NC}"
    DNS_OK=true
else
    echo -e "${RED}✗ DNS mismatch! Update your domain DNS to point to ${SERVER_IP}${NC}"
    DNS_OK=false
fi

# Check if port 80 is accessible
echo -e "\nChecking port 80 accessibility..."
if nc -z -w5 ${DOMAIN} 80 2>/dev/null; then
    echo -e "${GREEN}✓ Port 80 is accessible${NC}"
    PORT_OK=true
else
    echo -e "${RED}✗ Port 80 is not accessible${NC}"
    PORT_OK=false
fi

# Check Docker
echo -e "\nChecking Docker..."
if command -v docker &> /dev/null && docker info &> /dev/null; then
    echo -e "${GREEN}✓ Docker is running${NC}"
    DOCKER_OK=true
else
    echo -e "${RED}✗ Docker is not available${NC}"
    DOCKER_OK=false
fi

# Check docker-compose
echo -e "\nChecking docker-compose..."
if command -v docker-compose &> /dev/null; then
    echo -e "${GREEN}✓ docker-compose is available${NC}"
    COMPOSE_OK=true
else
    echo -e "${RED}✗ docker-compose is not available${NC}"
    COMPOSE_OK=false
fi

# Final verdict
echo -e "\n${YELLOW}Environment Check Summary:${NC}"
echo "========================="

if [ "$DNS_OK" = true ] && [ "$PORT_OK" = true ] && [ "$DOCKER_OK" = true ] && [ "$COMPOSE_OK" = true ]; then
    echo -e "${GREEN}✓ Environment is ready for SSL setup!${NC}"
    echo -e "${GREEN}You can now run: ./scripts/setup-ssl.sh${NC}"
    exit 0
else
    echo -e "${RED}✗ Environment needs attention before SSL setup${NC}"
    echo ""
    echo "Required fixes:"
    
    if [ "$DNS_OK" != true ]; then
        echo "- Update DNS: Point ${DOMAIN} A record to ${SERVER_IP}"
    fi
    
    if [ "$PORT_OK" != true ]; then
        echo "- Ensure port 80 is open in firewall"
        echo "- Check if another service is using port 80"
    fi
    
    if [ "$DOCKER_OK" != true ]; then
        echo "- Install and start Docker"
    fi
    
    if [ "$COMPOSE_OK" != true ]; then
        echo "- Install docker-compose"
    fi
    
    exit 1
fi