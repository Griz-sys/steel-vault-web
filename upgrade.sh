#!/bin/bash

# Steel Vault Application Upgrade Script
# Automatically deploys code changes to DigitalOcean droplet using Terraform state

set -e  # Exit on any error

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Configuration
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TERRAFORM_DIR="$SCRIPT_DIR/terraform/digitalocean"
COMPOSE_FILE="docker-compose.prod.yml"
ENV_FILE=".env.prod"

# Default image tag
DEFAULT_TAG="latest"
IMAGE_TAG="${1:-$DEFAULT_TAG}"

# Functions
log_info() {
    echo -e "${GREEN}[INFO]${NC} $1"
}

log_warn() {
    echo -e "${YELLOW}[WARN]${NC} $1"
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

log_debug() {
    echo -e "${BLUE}[DEBUG]${NC} $1"
}

# Check prerequisites
check_prerequisites() {
    log_info "Checking prerequisites..."
    
    # Check if terraform directory exists
    if [ ! -d "$TERRAFORM_DIR" ]; then
        log_error "Terraform directory not found: $TERRAFORM_DIR"
        exit 1
    fi
    
    # Check if terraform state exists
    if [ ! -f "$TERRAFORM_DIR/terraform.tfstate" ]; then
        log_error "Terraform state not found. Please run terraform apply first."
        exit 1
    fi
    
    # Check if docker-compose.prod.yml exists
    if [ ! -f "$SCRIPT_DIR/$COMPOSE_FILE" ]; then
        log_error "Production compose file not found: $COMPOSE_FILE"
        exit 1
    fi
    
    # Check required commands
    for cmd in terraform ssh docker; do
        if ! command -v $cmd &> /dev/null; then
            log_error "$cmd is required but not installed"
            exit 1
        fi
    done
    
    log_info "Prerequisites check passed ✅"
}

# Get droplet information from terraform state
get_terraform_outputs() {
    log_info "Retrieving droplet information from Terraform state..."
    
    cd "$TERRAFORM_DIR"
    
    # Check if terraform state is accessible
    if ! terraform show &> /dev/null; then
        log_error "Unable to read Terraform state. Please ensure you're in the correct directory and have proper permissions."
        exit 1
    fi
    
    DROPLET_IP=$(terraform output -raw droplet_ip 2>/dev/null)
    SSH_COMMAND=$(terraform output -raw ssh_connection_command 2>/dev/null)
    DOMAIN_NAME=$(terraform output -raw domain_name 2>/dev/null)
    
    if [ -z "$DROPLET_IP" ]; then
        log_error "Could not retrieve droplet IP from Terraform state"
        exit 1
    fi
    
    log_info "Droplet IP: $DROPLET_IP"
    log_info "Domain: $DOMAIN_NAME"
}

# Test SSH connectivity
test_ssh_connection() {
    log_info "Testing SSH connection to droplet..."
    
    if ssh -o StrictHostKeyChecking=no -o ConnectTimeout=10 root@$DROPLET_IP "echo 'SSH connection successful'" &>/dev/null; then
        log_info "SSH connection successful ✅"
    else
        log_error "Unable to connect to droplet via SSH. Please check:"
        echo "  - Droplet is running"
        echo "  - SSH key is properly configured"
        echo "  - Network connectivity"
        exit 1
    fi
}

# Update image tags in environment
update_image_tags() {
    log_info "Updating image tags to: $IMAGE_TAG"
    
    # Create temporary compose file with updated image tags
    local temp_compose="/tmp/docker-compose.prod.yml"
    
    # Replace image tags in compose file - be more specific to avoid cutting off closing braces
    sed "s|ghcr.io/adimis-ai/steel-vault/web:[^}]*|ghcr.io/adimis-ai/steel-vault/web:$IMAGE_TAG|g" "$SCRIPT_DIR/$COMPOSE_FILE" > "$temp_compose"
    sed -i "s|ghcr.io/adimis-ai/steel-vault/worker:[^}]*|ghcr.io/adimis-ai/steel-vault/worker:$IMAGE_TAG|g" "$temp_compose"
    
    log_debug "Updated compose file created at $temp_compose"
}

# Deploy to droplet
deploy_to_droplet() {
    log_info "Deploying application with image tag: $IMAGE_TAG"
    
    # Create deployment directory on droplet
    local remote_dir="/opt/steel-vault"
    
    ssh -o StrictHostKeyChecking=no root@$DROPLET_IP << EOF
set -e

# Create deployment directory if it doesn't exist
mkdir -p $remote_dir
cd $remote_dir

# Backup current configuration
if [ -f docker-compose.prod.yml ]; then
    cp docker-compose.prod.yml docker-compose.prod.yml.backup.\$(date +%Y%m%d_%H%M%S)
fi

echo "📋 Preparing for deployment..."
EOF

    # Copy updated compose file to droplet
    log_info "Uploading updated configuration..."
    scp -o StrictHostKeyChecking=no /tmp/docker-compose.prod.yml root@$DROPLET_IP:$remote_dir/
    
    # Copy environment file if it exists locally
    if [ -f "$SCRIPT_DIR/$ENV_FILE" ]; then
        log_info "Uploading environment configuration..."
        scp -o StrictHostKeyChecking=no "$SCRIPT_DIR/$ENV_FILE" root@$DROPLET_IP:$remote_dir/
    fi
    
    # Execute deployment commands on droplet
    ssh -o StrictHostKeyChecking=no root@$DROPLET_IP << EOF
set -e
cd $remote_dir

echo "🔄 Pulling latest images..."
docker-compose -f docker-compose.prod.yml pull

echo "🔄 Updating services..."
docker-compose -f docker-compose.prod.yml up -d

echo "🔄 Restarting nginx to refresh network connections..."
docker-compose -f docker-compose.prod.yml restart nginx

echo "⏳ Waiting for services to stabilize..."
sleep 10

echo "🧹 Cleaning up old images..."
docker image prune -f

echo "📊 Checking service status..."
docker-compose -f docker-compose.prod.yml ps

echo "✅ Deployment completed successfully!"
EOF

    # Clean up temporary files
    rm -f /tmp/docker-compose.prod.yml
}

# Verify deployment
verify_deployment() {
    log_info "Verifying deployment..."
    
    # Wait a moment for services to start
    sleep 10
    
    # Check if services are running
    ssh -o StrictHostKeyChecking=no root@$DROPLET_IP << 'EOF'
cd /opt/steel-vault

echo "Service Status:"
echo "==============="
docker-compose -f docker-compose.prod.yml ps

echo ""
echo "Health Checks:"
echo "=============="

# Check web service health
if docker-compose -f docker-compose.prod.yml exec -T web curl -f http://localhost:3000/api/health &>/dev/null; then
    echo "✅ Web service: Healthy"
else
    echo "❌ Web service: Unhealthy"
fi

# Check nginx can connect to web service
if docker exec steelvault_nginx wget -qO- --timeout=5 http://web:3000/api/health &>/dev/null; then
    echo "✅ Nginx -> Web connectivity: Working"
else
    echo "❌ Nginx -> Web connectivity: Failed"
fi

# Check database connection
if docker-compose -f docker-compose.prod.yml exec -T db pg_isready -U ${DB_USER:-postgres} -d ${DB_NAME:-steelvault_prod} &>/dev/null; then
    echo "✅ Database: Healthy"
else
    echo "❌ Database: Unhealthy"
fi

# Test external access
if curl -f -k --connect-timeout 10 --max-time 20 "https://steel-vault.com/api/health" &>/dev/null; then
    echo "✅ External HTTPS access: Working"
else
    echo "❌ External HTTPS access: Failed"
fi
EOF
}

# Show deployment summary
show_summary() {
    log_info "🎉 Upgrade completed successfully!"
    echo ""
    echo "📋 Deployment Summary:"
    echo "======================"
    echo "🏷️  Image Tag: $IMAGE_TAG"
    echo "🌐 Application URL: https://$DOMAIN_NAME"
    echo "💻 Droplet IP: $DROPLET_IP"
    echo "🔗 SSH Command: $SSH_COMMAND"
    echo ""
    echo "🔍 To check logs:"
    echo "   $SSH_COMMAND"
    echo "   cd /opt/steel-vault"
    echo "   docker-compose -f docker-compose.prod.yml logs -f"
    echo ""
    echo "🔄 To rollback (if needed):"
    echo "   ./upgrade.sh <previous-tag>"
    echo ""
    echo "🔧 If you see 502 Bad Gateway after upgrade:"
    echo "   ssh root@$DROPLET_IP 'cd /opt/steel-vault && docker-compose -f docker-compose.prod.yml restart nginx'"
}

# Show usage information
show_usage() {
    echo "Steel Vault Application Upgrade Script"
    echo ""
    echo "Usage: $0 [IMAGE_TAG]"
    echo ""
    echo "Arguments:"
    echo "  IMAGE_TAG    Optional. Docker image tag to deploy (default: latest)"
    echo "               Can be 'latest', a git SHA, or any valid tag"
    echo ""
    echo "Examples:"
    echo "  $0                    # Deploy latest tag"
    echo "  $0 latest            # Deploy latest tag"
    echo "  $0 abc123def         # Deploy specific git SHA"
    echo "  $0 v1.2.3            # Deploy specific version tag"
    echo "  $0 feature-branch    # Deploy specific branch tag"
    echo ""
    echo "Prerequisites:"
    echo "  - Terraform state must exist (run terraform apply first)"
    echo "  - SSH access to the droplet"
    echo "  - Docker images must be available in GHCR"
}

# Main execution function
main() {
    if [ "$1" = "-h" ] || [ "$1" = "--help" ]; then
        show_usage
        exit 0
    fi
    
    log_info "🚀 Starting Steel Vault upgrade process..."
    log_info "Target image tag: $IMAGE_TAG"
    echo ""
    
    # Execute upgrade steps
    check_prerequisites
    get_terraform_outputs
    test_ssh_connection
    update_image_tags
    deploy_to_droplet
    verify_deployment
    show_summary
}

# Execute main function with all arguments
main "$@"