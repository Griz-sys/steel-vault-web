#!/bin/bash

# Steel Vault DigitalOcean Deployment Script
# This script automates the deployment process after Terraform provisioning

set -e  # Exit on any error

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Configuration
TERRAFORM_DIR="$(dirname "$0")"
PROJECT_ROOT="$(dirname "$TERRAFORM_DIR")"
COMPOSE_FILE="docker-compose.prod.yml"
ENV_FILE=".env.prod"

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

check_prerequisites() {
    log_info "Checking prerequisites..."
    
    # Check if terraform is installed
    if ! command -v terraform &> /dev/null; then
        log_error "Terraform is not installed. Please install it first."
        exit 1
    fi
    
    # Check if terraform.tfvars exists
    if [ ! -f "$TERRAFORM_DIR/terraform.tfvars" ]; then
        log_error "terraform.tfvars not found. Please copy from terraform.tfvars.example and configure it."
        exit 1
    fi
    
    # Using existing SSH key 'steelvault' (fingerprint: df:48:14:8b:e1:12:c0:7d:b9:09:fb:fd:54:ea:d7:3e)
    log_info "Using existing SSH key configured in DigitalOcean"
    
    log_info "Prerequisites check completed."
}

terraform_init() {
    log_info "Initializing Terraform..."
    cd "$TERRAFORM_DIR"
    terraform init
}

terraform_plan() {
    log_info "Creating Terraform execution plan..."
    cd "$TERRAFORM_DIR"
    terraform plan -out=tfplan
}

terraform_apply() {
    log_info "Applying Terraform configuration..."
    cd "$TERRAFORM_DIR"
    terraform apply tfplan
    
    # Clean up plan file
    rm -f tfplan
}

get_droplet_ip() {
    cd "$TERRAFORM_DIR"
    DROPLET_IP=$(terraform output -raw droplet_ip)
    echo "$DROPLET_IP"
}

wait_for_droplet() {
    local droplet_ip=$1
    log_info "Waiting for droplet to be ready..."
    
    local max_attempts=30
    local attempt=0
    
    while [ $attempt -lt $max_attempts ]; do
        if ssh -o StrictHostKeyChecking=no -o ConnectTimeout=10 root@$droplet_ip "echo 'Connection successful'" &>/dev/null; then
            log_info "Droplet is ready!"
            return 0
        fi
        
        log_info "Attempt $((attempt + 1))/$max_attempts - Droplet not ready yet, waiting..."
        sleep 30
        attempt=$((attempt + 1))
    done
    
    log_error "Droplet did not become ready within expected time"
    return 1
}

deploy_application() {
    local droplet_ip=$1
    log_info "Deploying application to droplet..."
    
    # Create temporary deployment directory
    local temp_dir=$(mktemp -d)
    
    # Copy necessary files
    cp "$PROJECT_ROOT/$COMPOSE_FILE" "$temp_dir/"
    cp "$PROJECT_ROOT/$ENV_FILE" "$temp_dir/"
    cp -r "$PROJECT_ROOT/nginx" "$temp_dir/" 2>/dev/null || true
    
    # Upload files to droplet
    log_info "Uploading application files..."
    scp -o StrictHostKeyChecking=no -r "$temp_dir"/* root@$droplet_ip:/opt/steel-vault/
    
    # Execute deployment on droplet
    log_info "Starting application services..."
    ssh -o StrictHostKeyChecking=no root@$droplet_ip << EOF
cd /opt/steel-vault

# Authenticate with GitHub Container Registry
echo "Authenticating with GitHub Container Registry..."
echo '$GITHUB_TOKEN' | docker login ghcr.io -u adimis-ai --password-stdin

# Pull Docker images
docker-compose -f docker-compose.prod.yml pull

# Start services
docker-compose -f docker-compose.prod.yml up -d

# Wait for services to start
sleep 30

# Check service status
if docker-compose -f docker-compose.prod.yml ps | grep -q "Up"; then
    echo "✅ Application deployment successful!"
    docker-compose -f docker-compose.prod.yml ps
else
    echo "❌ Application deployment failed!"
    docker-compose -f docker-compose.prod.yml logs --tail=50
    exit 1
fi
EOF
    
    # Clean up temporary directory
    rm -rf "$temp_dir"
    
    log_info "Application deployed successfully!"
}

setup_ssl() {
    local droplet_ip=$1
    local domain=$(cd "$TERRAFORM_DIR" && terraform output -raw domain_name)
    local cert_name=$(cd "$TERRAFORM_DIR" && terraform output -raw ssl_certificate_name)
    
    log_info "Using existing SSL certificate: $cert_name for $domain..."
    
    ssh -o StrictHostKeyChecking=no root@$droplet_ip << EOF
# SSL certificate 'steel-vault-certificate-v1' is already configured in DigitalOcean
# No need to generate new certificates - using existing one
echo "✅ Using existing SSL certificate: $cert_name"
echo "Certificate fingerprint: a1c0f20f6441bb337d2f411d5cd26d4af3fd3ea3"
EOF
}

show_deployment_info() {
    cd "$TERRAFORM_DIR"
    
    local droplet_ip=$(terraform output -raw droplet_ip)
    local domain=$(terraform output -raw domain_name)
    local ssh_command=$(terraform output -raw ssh_connection_command)
    
    log_info "🎉 Deployment completed successfully!"
    echo ""
    echo "📋 Deployment Information:"
    echo "=========================="
    echo "🌐 Domain: https://$domain"
    echo "🖥️  Droplet IP: $droplet_ip"
    echo "🔑 SSH Access: $ssh_command"
    echo ""
    echo "🔧 Management Commands:"
    echo "======================"
    echo "• View logs: ssh root@$droplet_ip 'cd /opt/steel-vault && docker-compose logs'"
    echo "• Restart app: ssh root@$droplet_ip 'cd /opt/steel-vault && docker-compose restart'"
    echo "• Update app: ssh root@$droplet_ip '/opt/steel-vault/deploy.sh'"
    echo ""
    echo "📊 Monitor your application at: https://$domain"
}

main() {
    log_info "🚀 Starting Steel Vault deployment to DigitalOcean..."
    
    # Run deployment steps
    check_prerequisites
    terraform_init
    terraform_plan
    terraform_apply
    
    # Get droplet IP and wait for it to be ready
    DROPLET_IP=$(get_droplet_ip)
    wait_for_droplet "$DROPLET_IP"
    
    # Deploy application
    deploy_application "$DROPLET_IP"
    
    # Setup SSL (optional, comment out if not needed immediately)
    # setup_ssl "$DROPLET_IP"
    
    # Show final information
    show_deployment_info
}

# Parse command line arguments
case "${1:-}" in
    "plan")
        check_prerequisites
        terraform_init
        terraform_plan
        ;;
    "apply")
        check_prerequisites
        terraform_init
        terraform_apply
        ;;
    "deploy-only")
        DROPLET_IP=$(get_droplet_ip)
        deploy_application "$DROPLET_IP"
        ;;
    "ssl-setup")
        DROPLET_IP=$(get_droplet_ip)
        setup_ssl "$DROPLET_IP"
        ;;
    "destroy")
        log_warn "This will destroy all infrastructure. Are you sure? (type 'yes' to continue)"
        read confirmation
        if [ "$confirmation" = "yes" ]; then
            cd "$TERRAFORM_DIR"
            terraform destroy
        else
            log_info "Destruction cancelled."
        fi
        ;;
    *)
        main
        ;;
esac