#!/bin/bash

# Script to setup worker as PM2 service
# Run this on your production droplet

set -e

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo -e "${GREEN}Setting up Steel Vault Worker with PM2...${NC}"

# Check if PM2 is installed
if ! command -v pm2 &> /dev/null; then
    echo -e "${YELLOW}PM2 not found. Installing PM2...${NC}"
    sudo npm install -g pm2
fi

# Get project directory (default to /opt/steel-vault)
PROJECT_DIR="${1:-/opt/steel-vault}"

if [ ! -d "$PROJECT_DIR" ]; then
    echo "Error: Project directory $PROJECT_DIR does not exist"
    exit 1
fi

cd "$PROJECT_DIR"

# Check if worker is already running
if pm2 list | grep -q "steel-vault-worker"; then
    echo -e "${YELLOW}Worker already exists in PM2. Restarting...${NC}"
    pm2 restart steel-vault-worker
else
    echo -e "${GREEN}Starting worker with PM2...${NC}"
    pm2 start npm --name "steel-vault-worker" -- run start:worker
fi

# Save PM2 configuration
pm2 save

echo -e "${GREEN}✓ Worker setup complete!${NC}"
echo ""
echo "Useful commands:"
echo "  - View logs: pm2 logs steel-vault-worker"
echo "  - Check status: pm2 status"
echo "  - Restart: pm2 restart steel-vault-worker"
echo "  - Stop: pm2 stop steel-vault-worker"
