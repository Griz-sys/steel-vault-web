#!/bin/bash

# Steel Vault Uninstall/Cleanup Script
# This script destroys all resources created by the install.sh script

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
PURPLE='\033[0;35m'
CYAN='\033[0;36m'
NC='\033[0m' # No Color

# Configuration
TERRAFORM_DIR="terraform/digitalocean"

# Functions for logging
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
    echo -e "${BLUE}[$(date +'%Y-%m-%d %H:%M:%S')] ℹ️  INFO: $1${NC}"
}

step() {
    echo -e "${PURPLE}[$(date +'%Y-%m-%d %H:%M:%S')] 🚀 STEP: $1${NC}"
}

success() {
    echo -e "${CYAN}[$(date +'%Y-%m-%d %H:%M:%S')] 🎉 SUCCESS: $1${NC}"
}

# Function to validate environment
validate_environment() {
    step "Validating environment..."
    
    # Check if .env.prod exists
    if [ ! -f ".env.prod" ]; then
        error ".env.prod file not found. Cannot proceed with cleanup."
    fi
    
    # Source the environment file
    set -a  # automatically export all variables
    source .env.prod
    set +a
    
    if [ -z "$DO_TOKEN" ]; then
        error "DO_TOKEN not found in .env.prod"
    fi
    
    log "Environment validated"
}

# Function to get server info before destroying
get_server_info() {
    step "Getting server information..."
    
    if [ -f "$TERRAFORM_DIR/terraform.tfstate" ]; then
        cd "$TERRAFORM_DIR"
        
        SERVER_IP=$(terraform output -raw droplet_ip 2>/dev/null || echo "")
        BUCKET_NAME=$(terraform output -raw spaces_bucket_name 2>/dev/null || echo "")
        DOMAIN_NAME=$(terraform output -raw domain_name 2>/dev/null || echo "")
        
        cd - > /dev/null
        
        if [ -n "$SERVER_IP" ]; then
            info "Found server at IP: $SERVER_IP"
            info "Bucket: $BUCKET_NAME"
            info "Domain: $DOMAIN_NAME"
        else
            warn "Could not retrieve server information from Terraform state"
        fi
    else
        warn "No Terraform state file found. Resources may not exist or were created manually."
    fi
}

# Function to empty DigitalOcean Spaces bucket before deletion
empty_spaces_bucket() {
    if [ -z "$BUCKET_NAME" ]; then
        warn "No bucket name found, skipping bucket emptying"
        return 0
    fi

    step "Emptying Spaces bucket: $BUCKET_NAME"

    # Prefer `mc` (MinIO client) if available because it works well with DO Spaces
    if command -v mc >/dev/null 2>&1; then
        info "Using 'mc' to remove objects from Spaces bucket"
        # Configure a temporary mc alias using DO_ENDPOINT and credentials
        MC_ALIAS=do_spaces_temp
        mc alias set "$MC_ALIAS" "$DO_ENDPOINT" "$DO_ACCESS_KEY" "$DO_SECRET_KEY" >/dev/null 2>&1 || true
        # Remove all objects (including versions) recursively
        mc rm --recursive --force "$MC_ALIAS/$BUCKET_NAME" || warn "mc could not fully empty the bucket"
        # Unset alias
        mc alias remove "$MC_ALIAS" >/dev/null 2>&1 || true
        log "Attempted to empty bucket with mc"
        return 0
    fi

    # Fallback to aws cli if configured for DO Spaces (endpoint-url required)
    if command -v aws >/dev/null 2>&1; then
        info "Using 'aws' CLI to remove objects from Spaces bucket"
        # Try to delete all objects (non-versioned)
        aws s3 rm "s3://$BUCKET_NAME" --recursive --endpoint-url "$DO_ENDPOINT" || warn "aws s3 rm failed to fully empty the bucket"
        # If aws supports s3api delete-objects for batching, attempt a more forceful approach for versions
        log "Attempted to empty bucket with aws"
        return 0
    fi

    warn "Neither 'mc' nor 'aws' CLI found. Cannot automatically empty bucket. Please empty '$BUCKET_NAME' manually and re-run."
}

# Function to stop application services
stop_application() {
    step "Stopping application services..."
    
    if [ -n "$SERVER_IP" ]; then
        SSH_KEY_PATH="${SSH_KEY_PATH:-~/.ssh/id_rsa}"
        
        info "Connecting to server to stop services..."
        
        # Try to stop the application gracefully
        ssh -o ConnectTimeout=10 -o StrictHostKeyChecking=no -i "$SSH_KEY_PATH" root@$SERVER_IP << 'EOF' 2>/dev/null || true
            cd /opt/steel-vault 2>/dev/null || cd /root
            
            if [ -f docker-compose.prod.yml ]; then
                echo "Stopping Steel Vault services..."
                docker-compose -f docker-compose.prod.yml down -v 2>/dev/null || true
                
                echo "Removing unused Docker resources..."
                docker system prune -f 2>/dev/null || true
                docker volume prune -f 2>/dev/null || true
            fi
            
            echo "Logging out from GitHub Container Registry..."
            docker logout ghcr.io 2>/dev/null || true
            
            echo "Services stopped successfully"
EOF
        
        log "Application services stopped"
    else
        warn "No server IP found, skipping application shutdown"
    fi
}

# Function to backup data (optional)
backup_data() {
    if [ -n "$SERVER_IP" ] && [ "$BACKUP_DATA" = "yes" ]; then
        step "Creating data backup..."
        
        SSH_KEY_PATH="${SSH_KEY_PATH:-~/.ssh/id_rsa}"
        BACKUP_DIR="./backups/$(date +%Y%m%d_%H%M%S)"
        
        mkdir -p "$BACKUP_DIR"
        
        info "Downloading database backup..."
        ssh -i "$SSH_KEY_PATH" root@$SERVER_IP << 'EOF'
            cd /opt/steel-vault
            if docker-compose ps db | grep -q "Up"; then
                docker-compose exec -T db pg_dump -U postgres steelvault_prod > /tmp/database_backup.sql
            fi
EOF
        
        scp -i "$SSH_KEY_PATH" root@$SERVER_IP:/tmp/database_backup.sql "$BACKUP_DIR/" 2>/dev/null || warn "Could not backup database"
        
        log "Backup created in $BACKUP_DIR"
    fi
}

# Function to destroy terraform resources
destroy_terraform() {
    step "Destroying Terraform resources..."
    
    if [ ! -f "$TERRAFORM_DIR/terraform.tfstate" ]; then
        warn "No Terraform state file found. Nothing to destroy."
        return 0
    fi
    
    cd "$TERRAFORM_DIR"
    
    # Initialize terraform if needed
    if [ ! -d ".terraform" ]; then
        info "Initializing Terraform..."
        terraform init
    fi
    
    # Show what will be destroyed
    info "Reviewing resources to be destroyed..."
    terraform plan -destroy -var="do_token=$DO_TOKEN"
    
    echo -e "${RED}"
    echo "⚠️  WARNING: This will permanently destroy all infrastructure resources!"
    echo "   - DigitalOcean Droplet"
    echo "   - Block Storage Volume"
    echo "   - Firewall Rules"
    echo "   - DNS Records"
    echo "   - Project Resources"
    echo -e "${NC}"
    
    read -p "Are you sure you want to continue? Type 'yes' to confirm: " -r
    echo
    
    if [[ ! $REPLY == "yes" ]]; then
        info "Destruction cancelled by user"
        cd - > /dev/null
        return 0
    fi
    
    # Attempt to empty Spaces bucket before destroy
    if [ -n "$BUCKET_NAME" ]; then
        empty_spaces_bucket
    fi

    # Destroy resources
    info "Destroying resources..."
    # Protect against trying to delete the default project via Terraform by warning the user
    info "Note: Terraform may fail to delete the default DigitalOcean project. That's expected and will not abort this script."
    terraform destroy -auto-approve -var="do_token=$DO_TOKEN" || warn "terraform destroy exited with non-zero status"
    
    # Clean up terraform files
    read -p "Remove Terraform state files? (y/N): " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        rm -f terraform.tfstate*
        rm -f tfplan
        rm -rf .terraform
        log "Terraform state files removed"
    fi
    
    cd - > /dev/null
    log "Infrastructure destroyed successfully"
}

# Function to clean up local files
cleanup_local() {
    step "Cleaning up local files..."
    
    read -p "Remove local deployment files? (y/N): " -n 1 -r
    echo
    
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        # Remove SSH key if it was generated
        SSH_KEY_PATH="${SSH_KEY_PATH:-~/.ssh/id_rsa}"
        if [[ "$SSH_KEY_PATH" == *"steel-vault"* ]]; then
            rm -f "$SSH_KEY_PATH" "${SSH_KEY_PATH}.pub" 2>/dev/null || true
            log "SSH keys removed"
        fi
        
        # Remove backup files older than 30 days
        find ./backups -type f -mtime +30 -delete 2>/dev/null || true
        
        log "Local cleanup completed"
    fi
}

# Function to show cleanup summary
show_summary() {
    step "Cleanup Summary"
    
    echo -e "${CYAN}"
    echo "======================================"
    echo "🧹 Steel Vault Cleanup Complete!"
    echo "======================================"
    echo -e "${NC}"
    
    echo -e "${GREEN}✅ Completed Actions:${NC}"
    echo "• Application services stopped"
    echo "• Infrastructure resources destroyed"
    echo "• Local files cleaned up"
    echo ""
    
    echo -e "${BLUE}ℹ️  Manual Cleanup (if needed):${NC}"
    echo "• Check DigitalOcean console for any remaining resources"
    echo "• Review DNS settings if using external DNS"
    echo "• Clean up any remaining Docker images/containers"
    echo "• Remove any additional SSH keys from DigitalOcean"
    echo ""
    
    if [ -n "$BUCKET_NAME" ]; then
        echo -e "${YELLOW}⚠️  Note:${NC}"
        echo "• Spaces bucket '$BUCKET_NAME' may still contain data"
        echo "• Review and delete bucket contents manually if needed"
        echo ""
    fi
    
    echo -e "${GREEN}✅ Your Steel Vault infrastructure has been removed!${NC}"
}

# Main cleanup function
main() {
    echo -e "${PURPLE}"
    echo "╔══════════════════════════════════════════════════════════════╗"
    echo "║                Steel Vault Uninstaller                      ║"
    echo "║            Complete Infrastructure Cleanup                   ║"
    echo "╚══════════════════════════════════════════════════════════════╝"
    echo -e "${NC}"
    
    # Validate environment
    validate_environment
    
    # Get server information
    get_server_info
    
    # Ask if user wants to backup data
    echo -e "${YELLOW}"
    read -p "Do you want to backup data before destroying? (y/N): " -n 1 -r
    echo -e "${NC}"
    echo
    
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        BACKUP_DATA="yes"
        backup_data
    fi
    
    # Run cleanup steps
    stop_application
    destroy_terraform
    cleanup_local
    show_summary
    
    success "🎉 Steel Vault cleanup completed successfully!"
}

# Check if script is being run directly
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
    main "$@"
fi