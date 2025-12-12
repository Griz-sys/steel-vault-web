#!/bin/bash

# Steel Vault Deployment Helper
# Shows usage information for all deployment scripts

# Colors
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
PURPLE='\033[0;35m'
CYAN='\033[0;36m'
NC='\033[0m'

echo -e "${PURPLE}"
echo "╔══════════════════════════════════════════════════════════════╗"
echo "║                  Steel Vault Deployment                     ║"
echo "║                     Command Reference                        ║"
echo "╚══════════════════════════════════════════════════════════════╝"
echo -e "${NC}"
echo

echo -e "${CYAN}📋 Available Commands:${NC}"
echo

echo -e "${GREEN}1. Pre-flight Check${NC}"
echo -e "   ${BLUE}./precheck.sh${NC}"
echo "   • Validates environment and dependencies"
echo "   • Checks configuration files"
echo "   • Tests DigitalOcean API connectivity"
echo "   • Verifies Docker images accessibility"
echo

echo -e "${GREEN}2. Complete Installation${NC}"
echo -e "   ${BLUE}./install.sh${NC}"
echo "   • Installs all dependencies (Terraform, doctl)"
echo "   • Creates infrastructure on DigitalOcean"
echo "   • Deploys application with Docker Compose"
echo "   • Sets up SSL certificates"
echo "   • Provides deployment summary"
echo

echo -e "${GREEN}3. Complete Uninstallation${NC}"
echo -e "   ${BLUE}./uninstall.sh${NC}"
echo "   • Stops all application services"
echo "   • Destroys all infrastructure resources"
echo "   • Cleans up local files (optional)"
echo "   • Provides cleanup summary"
echo

echo -e "${CYAN}🚀 Quick Start:${NC}"
echo
echo -e "${YELLOW}# 1. Create your environment file${NC}"
echo "cp .env.prod.example .env.prod"
echo "# Edit .env.prod with your values"
echo
echo -e "${YELLOW}# 2. Run pre-flight checks${NC}"
echo "./precheck.sh"
echo
echo -e "${YELLOW}# 3. Deploy everything${NC}"
echo "./install.sh"
echo

echo -e "${CYAN}🛠️  Manual Operations:${NC}"
echo
echo -e "${GREEN}SSH to server:${NC}"
echo "ssh -i ~/.ssh/id_rsa root@\$SERVER_IP"
echo
echo -e "${GREEN}View application logs:${NC}"
echo "docker-compose -f /opt/steel-vault/docker-compose.prod.yml logs"
echo
echo -e "${GREEN}Restart services:${NC}"
echo "docker-compose -f /opt/steel-vault/docker-compose.prod.yml restart"
echo
echo -e "${GREEN}Run database migrations:${NC}"
echo "docker-compose -f /opt/steel-vault/docker-compose.prod.yml run web npx prisma migrate deploy"
echo
echo -e "${GREEN}Access database:${NC}"
echo "docker-compose -f /opt/steel-vault/docker-compose.prod.yml exec db psql -U postgres -d steelvault_prod"
echo

echo -e "${CYAN}📁 Configuration Files:${NC}"
echo
echo "• ${BLUE}.env.prod${NC} - Environment variables"
echo "• ${BLUE}docker-compose.prod.yml${NC} - Docker services"
echo "• ${BLUE}terraform/digitalocean/${NC} - Infrastructure code"
echo "• ${BLUE}nginx/${NC} - Web server configuration"
echo

echo -e "${CYAN}📖 Documentation:${NC}"
echo
echo "• ${BLUE}DEPLOYMENT.md${NC} - Detailed deployment guide"
echo "• ${BLUE}README.md${NC} - Project documentation"
echo

echo -e "${CYAN}🆘 Troubleshooting:${NC}"
echo
echo -e "${YELLOW}If deployment fails:${NC}"
echo "1. Check pre-flight results: ./precheck.sh"
echo "2. Verify environment variables in .env.prod"
echo "3. Check DigitalOcean account limits and billing"
echo "4. Review logs in /var/log/steel-vault-deployment.log"
echo
echo -e "${YELLOW}If application doesn't start:${NC}"
echo "1. SSH to server and check Docker logs"
echo "2. Verify database connectivity"
echo "3. Check SSL certificate status"
echo "4. Review firewall and DNS settings"
echo

echo -e "${GREEN}✅ Ready to deploy? Run: ${BLUE}./install.sh${NC}"
echo