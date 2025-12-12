#!/bin/bash

# Steel Vault Server Connection and Management Script
# This script helps you connect to your deployed Steel Vault server

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

# Load environment variables
if [ -f ".env.prod" ]; then
    set -a
    source .env.prod
    set +a
else
    echo -e "${RED}Error: .env.prod file not found${NC}"
    exit 1
fi

# Get server IP from terraform
TERRAFORM_DIR="terraform/digitalocean"
if [ -d "$TERRAFORM_DIR" ]; then
    cd "$TERRAFORM_DIR"
    SERVER_IP=$(terraform output -raw droplet_ip 2>/dev/null || echo "")
    cd - > /dev/null
fi

if [ -z "$SERVER_IP" ]; then
    echo -e "${RED}Error: Could not determine server IP${NC}"
    exit 1
fi

SSH_KEY_PATH="${SSH_KEY_PATH:-~/.ssh/id_rsa}"
SSH_KEY_PATH="${SSH_KEY_PATH/#~/$HOME}"

echo -e "${BLUE}Steel Vault Server Management${NC}"
echo "Server IP: $SERVER_IP"
echo "Domain: $SSL_DOMAIN"
echo ""

# Menu options
echo "Select an option:"
echo "1) Connect to server via SSH"
echo "2) View application logs"
echo "3) Check container status"
echo "4) Restart application"
echo "5) View server resources"
echo "6) Test database connection"
echo "7) View deployment logs"
echo "q) Quit"
echo ""

read -p "Enter your choice: " choice

case $choice in
    1)
        echo -e "${GREEN}Connecting to server...${NC}"
        ssh -i "$SSH_KEY_PATH" root@$SERVER_IP
        ;;
    2)
        echo -e "${GREEN}Viewing application logs...${NC}"
        ssh -i "$SSH_KEY_PATH" root@$SERVER_IP "cd /opt/steel-vault && docker-compose -f docker-compose.prod.yml logs --tail=50 -f"
        ;;
    3)
        echo -e "${GREEN}Checking container status...${NC}"
        ssh -i "$SSH_KEY_PATH" root@$SERVER_IP "cd /opt/steel-vault && docker-compose -f docker-compose.prod.yml ps"
        ;;
    4)
        echo -e "${YELLOW}Restarting application...${NC}"
        ssh -i "$SSH_KEY_PATH" root@$SERVER_IP "cd /opt/steel-vault && docker-compose -f docker-compose.prod.yml restart"
        echo -e "${GREEN}Application restarted${NC}"
        ;;
    5)
        echo -e "${GREEN}Checking server resources...${NC}"
        ssh -i "$SSH_KEY_PATH" root@$SERVER_IP "df -h && echo && free -h && echo && top -b -n1 | head -15"
        ;;
    6)
        echo -e "${GREEN}Testing database connection...${NC}"
        ssh -i "$SSH_KEY_PATH" root@$SERVER_IP "cd /opt/steel-vault && docker-compose -f docker-compose.prod.yml exec -T db pg_isready -U postgres"
        ;;
    7)
        echo -e "${GREEN}Viewing deployment logs...${NC}"
        ssh -i "$SSH_KEY_PATH" root@$SERVER_IP "cat /var/log/user-data.log"
        ;;
    q|Q)
        echo "Goodbye!"
        ;;
    *)
        echo -e "${RED}Invalid option${NC}"
        ;;
esac