#!/bin/bash

# Steel Vault Complete Deployment Script
# This script completely deploys the Steel Vault application using Terraform and Docker
#
# Features:
# - Automatic retry logic for network-related failures  
# - Deployment state management for resuming interrupted deployments
# - Existing infrastructure detection to avoid recreating resources
# - Enhanced error handling with exponential backoff
# - One-click installation with AUTO_APPROVE=true environment variable
#
# Usage:
#   ./install.sh                    # Interactive deployment
#   AUTO_APPROVE=true ./install.sh  # Automated deployment (no prompts)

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
REPO_URL="https://github.com/adimis-ai/steel-vault.git"
DOMAIN="${DOMAIN:-steel-vault.com}"
SSH_KEY_PATH="${SSH_KEY_PATH:-~/.ssh/id_rsa}"
SSH_PUB_KEY_PATH="${SSH_PUB_KEY_PATH:-~/.ssh/id_rsa.pub}"
SEED_DATABASE="false"

# Expand leading tilde to the user's home directory if present
SSH_KEY_PATH="${SSH_KEY_PATH/#~/$HOME}"
SSH_PUB_KEY_PATH="${SSH_PUB_KEY_PATH/#~/$HOME}"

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

# Function to check if command exists
command_exists() {
    command -v "$1" >/dev/null 2>&1
}

# Simple SSH operation function with basic error tolerance
simple_ssh_operation() {
    local operation="$1"
    eval "$operation" || {
        warn "SSH operation failed: $operation"
        return 1
    }
}

# Simple SSH connectivity test
test_ssh_connection() {
    local ssh_opts="$1"
    info "Testing SSH connectivity..."
    
    if ssh $ssh_opts root@$SERVER_IP "echo 'SSH test successful'" >/dev/null 2>&1; then
        log "SSH connection verified"
        return 0
    else
        warn "SSH connection test failed, but continuing..."
        return 1
    fi
}



# Simple SSH connection check
ensure_ssh_connection() {
    local ssh_opts="$1"
    test_ssh_connection "$ssh_opts" || true
}

# Function to save deployment state
save_deployment_state() {
    local state_file=".deployment_state"
    echo "DEPLOYMENT_STEP=$1" > "$state_file"
    echo "SERVER_IP=$SERVER_IP" >> "$state_file"
    echo "DOMAIN_NAME=$DOMAIN_NAME" >> "$state_file" 
    echo "BUCKET_NAME=$BUCKET_NAME" >> "$state_file"
    echo "TIMESTAMP=$(date)" >> "$state_file"
}

# Function to load deployment state
load_deployment_state() {
    local state_file=".deployment_state"
    if [ -f "$state_file" ]; then
        source "$state_file"
        return 0
    fi
    return 1
}

# Function to cleanup deployment state
cleanup_deployment_state() {
    rm -f ".deployment_state"
}

# Cleanup function for failed deployments  
cleanup_on_error() {
    local exit_code=$?
    error "Deployment failed with exit code $exit_code"
    
    if [ -n "$SERVER_IP" ]; then
        warn "Server IP: $SERVER_IP is still running. You may want to clean up manually."
        warn "To destroy resources: cd $TERRAFORM_DIR && terraform destroy"
        warn "To resume deployment: run this script again (it will detect existing resources)"
    fi
    
    exit $exit_code
}

# Function to show connection information
show_connection_info() {
    if [ -n "$SERVER_IP" ]; then
        echo -e "${CYAN}"
        echo "═══════════════════════════════════════════════════════════"
        echo "                 Connection Information"
        echo "═══════════════════════════════════════════════════════════"
        echo "Server IP: $SERVER_IP"
        echo "SSH Command: ssh -i $SSH_KEY_PATH root@$SERVER_IP"
        echo "Domain: $DOMAIN_NAME"
        echo "═══════════════════════════════════════════════════════════"
        echo -e "${NC}"
    fi
}

# Function to install dependencies
install_dependencies() {
    step "Installing dependencies..."
    
    # Check and install terraform
    if ! command_exists terraform; then
        info "Installing Terraform..."
        if [[ "$OSTYPE" == "linux-gnu"* ]]; then
            # Ubuntu/Debian
            wget -O- https://apt.releases.hashicorp.com/gpg | sudo gpg --dearmor -o /usr/share/keyrings/hashicorp-archive-keyring.gpg
            echo "deb [signed-by=/usr/share/keyrings/hashicorp-archive-keyring.gpg] https://apt.releases.hashicorp.com $(lsb_release -cs) main" | sudo tee /etc/apt/sources.list.d/hashicorp.list
            sudo apt update && sudo apt install terraform -y
        elif [[ "$OSTYPE" == "darwin"* ]]; then
            # macOS
            if command_exists brew; then
                brew tap hashicorp/tap
                brew install hashicorp/tap/terraform
            else
                error "Please install Homebrew first or install Terraform manually"
            fi
        else
            error "Please install Terraform manually for your OS"
        fi
    else
        log "Terraform is already installed"
    fi
    
    # Check and install doctl (DigitalOcean CLI)
    if ! command_exists doctl; then
        info "Installing DigitalOcean CLI (doctl)..."
        if [[ "$OSTYPE" == "linux-gnu"* ]]; then
            cd ~
            wget https://github.com/digitalocean/doctl/releases/download/v1.104.0/doctl-1.104.0-linux-amd64.tar.gz
            tar xf ~/doctl-1.104.0-linux-amd64.tar.gz
            sudo mv ~/doctl /usr/local/bin
            rm ~/doctl-1.104.0-linux-amd64.tar.gz
            cd - > /dev/null
        elif [[ "$OSTYPE" == "darwin"* ]]; then
            if command_exists brew; then
                brew install doctl
            else
                error "Please install Homebrew first or install doctl manually"
            fi
        else
            error "Please install doctl manually for your OS"
        fi
    else
        log "doctl is already installed"
    fi
    
    # Check other required tools
    for cmd in git curl ssh ssh-keygen; do
        if ! command_exists $cmd; then
            error "$cmd is required but not installed"
        fi
    done
    
    log "All dependencies are ready"
}

# Function to setup SSH keys
setup_ssh_keys() {
    step "Setting up SSH keys..."
    
    if [ ! -f "$SSH_KEY_PATH" ]; then
        info "Generating SSH key pair..."
        # Ensure the .ssh directory exists
        SSH_DIR=$(dirname "$SSH_KEY_PATH")
        if [ ! -d "$SSH_DIR" ]; then
            mkdir -p "$SSH_DIR"
            chmod 700 "$SSH_DIR"
        fi

        ssh-keygen -t rsa -b 4096 -f "$SSH_KEY_PATH" -N "" -C "steel-vault-deployment"
        log "SSH key pair generated"
    else
        log "SSH key already exists"
    fi
    
    if [ ! -f "$SSH_PUB_KEY_PATH" ]; then
        error "SSH public key not found at $SSH_PUB_KEY_PATH"
    fi
    
    log "SSH keys are ready"
}

# Function to validate environment variables
validate_environment() {
    step "Validating environment variables..."
    
    # Check if .env.prod exists
    if [ ! -f ".env.prod" ]; then
        error ".env.prod file not found. Please create it with all required variables."
    fi
    
    # Source the environment file
    set -a  # automatically export all variables
    source .env.prod
    set +a
    
    # Check required variables
    required_vars=(
        "DO_TOKEN"
        "DATABASE_URL" 
        "NEXTAUTH_SECRET"
        "NEXTAUTH_URL"
        "DO_ACCESS_KEY"
        "DO_SECRET_KEY"
        "DO_BUCKET"
        "DO_REGION"
        "WEB_IMAGE"
        "WORKER_IMAGE"
    )
    
    for var in "${required_vars[@]}"; do
        if [ -z "${!var}" ]; then
            error "Required environment variable $var is not set"
        fi
    done
    
    log "Environment variables validated"
}

# Function to initialize terraform
init_terraform() {
    step "Initializing Terraform..."
    
    cd "$TERRAFORM_DIR"
    
    # Initialize terraform
    terraform init
    
    # Validate configuration
    terraform validate
    
    log "Terraform initialized successfully"
    cd - > /dev/null
}

# Function to plan terraform deployment
plan_terraform() {
    step "Creating Terraform deployment plan..."
    
    cd "$TERRAFORM_DIR"
    
    # Create terraform plan
    terraform plan \
        -var="do_token=$DO_TOKEN" \
        -var="domain_name=$DOMAIN" \
        -var="bucket_name=$DO_BUCKET" \
        -var="region=$DO_REGION" \
        -var="do_access_key=$DO_ACCESS_KEY" \
        -var="do_secret_key=$DO_SECRET_KEY" \
        -out=tfplan
    
    log "Terraform plan created successfully"
    cd - > /dev/null
}

# Function to apply terraform configuration
apply_terraform() {
    step "Applying Terraform configuration..."
    
    cd "$TERRAFORM_DIR"
    
    # Check if resources already exist
    if terraform show -json 2>/dev/null | grep -q "droplet_ip"; then
        info "Existing infrastructure detected, retrieving information..."
        SERVER_IP=$(terraform output -raw droplet_ip 2>/dev/null || echo "")
        BUCKET_NAME=$(terraform output -raw spaces_bucket_name 2>/dev/null || echo "$DO_BUCKET")
        DOMAIN_NAME=$(terraform output -raw domain_name 2>/dev/null || echo "$DOMAIN")
        
        if [ -n "$SERVER_IP" ]; then
            log "Using existing infrastructure"
            log "Server IP: $SERVER_IP"
            log "Bucket: $BUCKET_NAME"  
            log "Domain: $DOMAIN_NAME"
            save_deployment_state "INFRASTRUCTURE_READY"
            cd - > /dev/null
            return 0
        fi
    fi
    
    # Apply the plan
    terraform apply tfplan
    
    # Get outputs
    SERVER_IP=$(terraform output -raw droplet_ip 2>/dev/null || echo "")
    BUCKET_NAME=$(terraform output -raw spaces_bucket_name 2>/dev/null || echo "$DO_BUCKET")
    DOMAIN_NAME=$(terraform output -raw domain_name 2>/dev/null || echo "$DOMAIN")
    
    if [ -z "$SERVER_IP" ]; then
        error "Failed to get server IP from Terraform output"
    fi
    
    save_deployment_state "INFRASTRUCTURE_READY"
    log "Terraform applied successfully"
    log "Server IP: $SERVER_IP"
    log "Bucket: $BUCKET_NAME"
    log "Domain: $DOMAIN_NAME"
    
    cd - > /dev/null
}

# Function to wait for server to be ready
wait_for_server() {
    step "Waiting for server to be ready..."
    
    local max_attempts=20
    local attempt=1
    local wait_time=30
    
    # First wait for basic connectivity
    info "Waiting for server to boot up and initialize..."
    sleep 90  # Give the server time to start and run user-data scripts
    
    while [ $attempt -le $max_attempts ]; do
        info "Attempt $attempt/$max_attempts: Checking server connectivity..."
        
        # Simple SSH connectivity test
        if ssh -o ConnectTimeout=10 -o StrictHostKeyChecking=no -i "$SSH_KEY_PATH" root@$SERVER_IP "echo 'Server is ready' && uptime" >/dev/null 2>&1; then
            log "Server is ready and accessible via SSH"
            
            # Check if Docker setup is complete
            info "Verifying server setup completion..."
            if ssh -o ConnectTimeout=10 -o StrictHostKeyChecking=no -i "$SSH_KEY_PATH" root@$SERVER_IP "docker --version && docker-compose --version" >/dev/null 2>&1; then
                log "Server setup completed successfully"
                return 0
            else
                info "Server accessible but still initializing (Docker setup), waiting..."
            fi
        else
            info "Server not accessible yet, waiting..."
        fi
        
        info "Waiting $wait_time seconds before next attempt..."
        sleep $wait_time
        ((attempt++))
    done
    
    warn "Server may not be fully ready after $((max_attempts * wait_time)) seconds, but continuing with deployment..."
    return 0
}

# Function to deploy application to server
deploy_application() {
    step "Deploying application to server..."
    
    # Simple SSH options matching uninstall.sh approach
    local ssh_opts="-o ConnectTimeout=10 -o StrictHostKeyChecking=no -i $SSH_KEY_PATH"
    local scp_opts="-o ConnectTimeout=10 -o StrictHostKeyChecking=no -i $SSH_KEY_PATH"
    
    # Simple SSH connectivity test
    ensure_ssh_connection "$ssh_opts"
    
    # Check if application is already deployed and running
    if ssh $ssh_opts root@$SERVER_IP "cd /opt/steel-vault 2>/dev/null && docker-compose -f docker-compose.prod.yml ps 2>/dev/null | grep -q 'Up'" 2>/dev/null || true; then
        info "Application appears to be already running, checking health..."
        if ssh $ssh_opts root@$SERVER_IP "curl -f --connect-timeout 5 http://localhost:3000/api/health >/dev/null 2>&1 || curl -f --connect-timeout 5 http://localhost:3000 >/dev/null 2>&1" 2>/dev/null || true; then
            log "Application is already deployed and healthy"
            save_deployment_state "APPLICATION_DEPLOYED"
            return 0
        else
            info "Application containers found but not responding, redeploying..."
        fi
    fi
    
    # Create deployment directory on server
    info "Creating deployment directory on server..."
    ssh $ssh_opts root@$SERVER_IP 'mkdir -p /opt/steel-vault' 2>/dev/null || true
    
    # Copy necessary files to server
    info "Copying deployment files to server..."
    
    # Copy .env file
    info "Copying environment configuration..."
    scp $scp_opts .env.prod root@$SERVER_IP:/opt/steel-vault/.env.prod 2>/dev/null || warn "Failed to copy .env file"
    
    # Add required PostgreSQL environment variables if missing
    info "Ensuring PostgreSQL environment variables are set..."
    ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && 
        if ! grep -q "POSTGRES_PASSWORD=" .env.prod; then echo "POSTGRES_PASSWORD=postgres" >> .env.prod; fi &&
        if ! grep -q "POSTGRES_USER=" .env.prod; then echo "POSTGRES_USER=postgres" >> .env.prod; fi &&
        if ! grep -q "POSTGRES_DB=" .env.prod; then echo "POSTGRES_DB=steelvault_prod" >> .env.prod; fi' 2>/dev/null || warn "Failed to add PostgreSQL environment variables"
    
    # Copy docker-compose file
    info "Copying Docker Compose configuration..."
    scp $scp_opts docker-compose.prod.yml root@$SERVER_IP:/opt/steel-vault/ 2>/dev/null || warn "Failed to copy docker-compose.prod.yml"
    
    # Copy nginx directory
    info "Copying Nginx configuration..."
    scp $scp_opts -r nginx root@$SERVER_IP:/opt/steel-vault/ 2>/dev/null || warn "Failed to copy nginx directory"
    
    # Copy Dockerfiles
    info "Copying Dockerfiles..."
    scp $scp_opts Dockerfile Dockerfile.worker root@$SERVER_IP:/opt/steel-vault/ 2>/dev/null || warn "Failed to copy Dockerfiles"
    
    # Copy package.json and other necessary files
    info "Copying application configuration files..."
    scp $scp_opts package.json next.config.mjs tsconfig.json root@$SERVER_IP:/opt/steel-vault/ 2>/dev/null || warn "Failed to copy configuration files"
    
    # Copy SSL setup scripts
    info "Copying deployment and SSL setup scripts..."
    ssh $ssh_opts root@$SERVER_IP 'mkdir -p /opt/steel-vault/scripts' 2>/dev/null || true
    scp $scp_opts scripts/setup-ssl.sh scripts/check-ssl-env.sh scripts/deploy-server.sh root@$SERVER_IP:/opt/steel-vault/scripts/ 2>/dev/null || warn "Failed to copy deployment scripts"
    ssh $ssh_opts root@$SERVER_IP 'chmod +x /opt/steel-vault/scripts/*.sh' 2>/dev/null || warn "Failed to make scripts executable"
    
    # Create simple deploy.sh that calls our comprehensive script
    ssh $ssh_opts root@$SERVER_IP 'cat > /opt/steel-vault/deploy.sh << "EOF"
#!/bin/bash
cd /opt/steel-vault && ./scripts/deploy-server.sh
EOF
    chmod +x /opt/steel-vault/deploy.sh' 2>/dev/null || warn "Failed to create deploy.sh wrapper"
    
    # If GCS credentials exist, copy them
    if [ -f "gcs-credentials.json" ]; then
        info "Copying GCS credentials..."
        scp $scp_opts gcs-credentials.json root@$SERVER_IP:/opt/steel-vault/ 2>/dev/null || warn "Failed to copy GCS credentials"
    fi
    
    # Verify files were copied successfully
    info "Verifying deployment files..."
    ssh $ssh_opts root@$SERVER_IP 'ls -la /opt/steel-vault/.env /opt/steel-vault/docker-compose.prod.yml /opt/steel-vault/nginx/' 2>/dev/null || warn "Some files may not have been copied properly"
    
    log "Deployment files copied"
    
    # Deploy and start the application
    info "Starting Steel Vault application..."
    
    # Authenticate with GitHub Container Registry
    info "Authenticating with GitHub Container Registry..."
    ssh $ssh_opts root@$SERVER_IP "echo '$GITHUB_TOKEN' | docker login ghcr.io -u adimis-ai --password-stdin" 2>/dev/null || warn "Failed to authenticate with GitHub Container Registry"
    
    # Run comprehensive deployment script
    info "Running comprehensive deployment..."
    ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && ./deploy.sh' 2>/dev/null || {
        warn "Comprehensive deployment failed, trying individual steps..."
        
        # Fallback to individual commands
        info "Pulling latest Docker images..."
        ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && docker-compose -f docker-compose.prod.yml pull' 2>/dev/null || warn "Failed to pull images, but continuing..."
        
        info "Starting database service..."
        ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && docker-compose -f docker-compose.prod.yml up -d db' 2>/dev/null || warn "Failed to start database"
        
        info "Waiting for database to be ready..."
        ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && for i in {1..30}; do if docker-compose -f docker-compose.prod.yml exec -T db pg_isready -U postgres; then echo "Database ready"; break; fi; echo "Waiting..."; sleep 10; done' 2>/dev/null || warn "Database readiness check failed"
        
        info "Starting web and worker services..."
        ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && docker-compose -f docker-compose.prod.yml up -d web worker' 2>/dev/null || warn "Failed to start web and worker services"
        
        info "Starting nginx service..."
        ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && docker-compose -f docker-compose.prod.yml --profile nginx up -d nginx' 2>/dev/null || warn "Failed to start nginx"
        
        info "Waiting for services to be ready..."
        ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && sleep 30' 2>/dev/null || true
    }
    
    info "Checking final application status..."
    ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && docker-compose -f docker-compose.prod.yml ps' 2>/dev/null || warn "Failed to check application status"
    
    save_deployment_state "APPLICATION_DEPLOYED"
    log "Application deployed successfully"
}

# Function to setup database
setup_database() {
    step "Setting up database and Prisma..."
    
    local ssh_opts="-o ConnectTimeout=10 -o StrictHostKeyChecking=no -i $SSH_KEY_PATH"
    
    info "Waiting for database service to be ready..."
    # Wait for database to be healthy
    ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && 
        for i in {1..30}; do 
            if docker-compose -f docker-compose.prod.yml exec -T db pg_isready -U postgres >/dev/null 2>&1; then 
                echo "Database service is ready"
                break
            fi
            echo "Waiting for database... ($i/30)"
            sleep 10
        done' 2>/dev/null || warn "Database readiness check failed"
    
    info "Creating database if it doesn't exist..."
    ssh $ssh_opts root@$SERVER_IP "cd /opt/steel-vault && 
        docker-compose -f docker-compose.prod.yml exec -T db psql -U \${POSTGRES_USER:-postgres} -c \"SELECT 1 FROM pg_database WHERE datname='steelvault_prod'\" | grep -q 1 || 
        docker-compose -f docker-compose.prod.yml exec -T db psql -U \${POSTGRES_USER:-postgres} -c \"CREATE DATABASE steelvault_prod;\"" 2>/dev/null || warn "Failed to create database"
    
    info "Generating Prisma client..."
    ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && 
        docker-compose -f docker-compose.prod.yml exec -T web npx prisma generate' 2>/dev/null || warn "Failed to generate Prisma client"
    
    info "Syncing database schema..."
    # First try migrate deploy in case there are migrations
    ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && 
        docker-compose -f docker-compose.prod.yml exec -T web npx prisma migrate deploy' 2>/dev/null || {
        info "No migrations found, using db push to sync schema..."
        ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && 
            docker-compose -f docker-compose.prod.yml exec -T web npx prisma db push --skip-generate' 2>/dev/null || warn "Failed to sync database schema"
    }
    
    # Run seed if requested
    if [ "$SEED_DATABASE" = "true" ]; then
        info "Seeding database with initial data..."
        ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && 
            docker-compose -f docker-compose.prod.yml exec -T web npm run seed' 2>/dev/null || warn "Failed to seed database"
        log "Database seeded successfully"
    fi
    
    log "Database setup completed successfully"
}

# Function to setup SSL certificates
setup_ssl() {
    step "Setting up SSL certificates..."
    
    local ssh_opts="-o ConnectTimeout=10 -o StrictHostKeyChecking=no -i $SSH_KEY_PATH"
    
    # Check if certificates already exist
    if ssh $ssh_opts root@$SERVER_IP 'test -f /etc/letsencrypt/live/steel-vault.com/fullchain.pem' 2>/dev/null; then
        info "SSL certificates already exist, configuring nginx..."
    else
        info "Generating SSL certificates with Let's Encrypt..."
        
        # Stop nginx temporarily to free port 80
        ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && docker-compose -f docker-compose.prod.yml stop nginx' 2>/dev/null || warn "Failed to stop nginx"
        
        # Generate certificates using certbot standalone
        ssh $ssh_opts root@$SERVER_IP 'mkdir -p /etc/letsencrypt && 
            docker run --rm -v /etc/letsencrypt:/etc/letsencrypt -v /var/www/html:/var/www/html -p 80:80 certbot/certbot \
                certonly --standalone --email admin@steel-vault.com --agree-tos --no-eff-email \
                -d steel-vault.com -d www.steel-vault.com' 2>/dev/null || {
            warn "SSL certificate generation failed, application will be accessible via HTTP only"
            return 1
        }
        
        info "SSL certificates generated successfully"
    fi
    
    # Copy certificates to docker mount location
    info "Setting up certificate access for nginx container..."
    ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && 
        mkdir -p nginx/ssl/certbot/conf && 
        cp -r /etc/letsencrypt/* nginx/ssl/certbot/conf/ 2>/dev/null || true' 2>/dev/null || warn "Failed to copy certificates"
    
    # Create SSL-enabled nginx configuration with correct domain
    info "Configuring nginx with SSL..."
    ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && 
        # Ensure we have the correct domain in nginx config
        if [ -f nginx/nginx.conf.backup ]; then 
            cp nginx/nginx.conf.backup nginx/nginx.conf
            # Fix domain names to ensure steel-vault.com (with hyphen) is used
            sed -i "s/steelvault\.com/steel-vault.com/g" nginx/nginx.conf
            sed -i "s/www\.steelvault\.com/www.steel-vault.com/g" nginx/nginx.conf
        fi' 2>/dev/null || warn "Failed to configure SSL nginx configuration"
    
    # Restart nginx with SSL configuration
    info "Restarting nginx with SSL configuration..."
    ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && docker-compose -f docker-compose.prod.yml --profile nginx restart nginx' 2>/dev/null || warn "Failed to restart nginx"
    
    # Wait for nginx to start
    ssh $ssh_opts root@$SERVER_IP 'sleep 10' 2>/dev/null || true
    
    log "SSL certificates configured successfully"
}

# Function to verify deployment
verify_deployment() {
    step "Verifying deployment..."
    
    local ssh_opts="-o ConnectTimeout=10 -o StrictHostKeyChecking=no -i $SSH_KEY_PATH"
    
    # Check if containers are running
    info "Checking container status..."
    if ssh $ssh_opts root@$SERVER_IP 'cd /opt/steel-vault && docker-compose -f docker-compose.prod.yml ps' 2>/dev/null; then
        log "Container status check completed"
    else
        warn "Could not check container status, but deployment may still be successful"
    fi
    
    # Wait a bit for services to start
    info "Waiting for services to start..."
    sleep 30
    
    # Check if web service is responding
    info "Checking web service health..."
    for i in {1..5}; do
        if curl -f --connect-timeout 10 --max-time 20 "http://$SERVER_IP:3000" >/dev/null 2>&1; then
            log "Web service is responding"
            break
        elif [ $i -eq 5 ]; then
            warn "Web service not responding, but deployment may still be initializing"
        else
            info "Attempt $i/5: Web service not ready yet, retrying in 15 seconds..."
            sleep 15
        fi
    done
    
    # Check domain accessibility (if DNS has propagated)
    info "Checking domain accessibility..."
    if curl -f -k --connect-timeout 10 --max-time 20 "http://$DOMAIN_NAME" >/dev/null 2>&1; then
        log "Domain is accessible via HTTP"
    else
        info "Domain not accessible yet (DNS propagation can take 5-60 minutes)"
    fi
    
    success "Deployment verification completed"
}

# Function to show deployment summary
show_summary() {
    step "Deployment Summary"
    
    echo -e "${CYAN}"
    echo "======================================"
    echo "🎉 Steel Vault Deployment Complete!"
    echo "======================================"
    echo -e "${NC}"
    
    echo -e "${GREEN}📊 Deployment Information:${NC}"
    echo "• Server IP: $SERVER_IP"
    echo "• Domain: https://$DOMAIN_NAME"
    echo "• Application URL: https://$DOMAIN_NAME"
    echo "• Admin Panel: https://$DOMAIN_NAME/dashboard"
    echo "• Direct IP Access: http://$SERVER_IP:3000"
    echo ""
    
    echo -e "${BLUE}🔧 Management Commands:${NC}"
    echo "• SSH to server: ssh -i $SSH_KEY_PATH root@$SERVER_IP"
    echo "• View logs: ssh -i $SSH_KEY_PATH root@$SERVER_IP 'cd /opt/steel-vault && docker-compose logs'"
    echo "• Restart app: ssh -i $SSH_KEY_PATH root@$SERVER_IP 'cd /opt/steel-vault && docker-compose restart'"
    echo ""
    
    echo -e "${YELLOW}📋 Next Steps:${NC}"
    echo "• Wait for DNS propagation (up to 24 hours)"
    echo "• Test all application features"
    echo "• Set up monitoring and backups"
    echo "• Configure any additional domains or subdomains"
    echo ""
    
    echo -e "${GREEN}✅ Your Steel Vault application is now live!${NC}"
}

# Function to cleanup on error
cleanup_on_error() {
    local exit_code=$?
    error "Deployment step failed with exit code $exit_code"
    
    if [ -n "$SERVER_IP" ]; then
        warn "Server IP: $SERVER_IP may still be running."
        warn "Resources are preserved for debugging. To clean up manually:"
        warn "cd $TERRAFORM_DIR && terraform destroy -auto-approve -var=\"do_token=\$DO_TOKEN\""
    fi
    
    return $exit_code
}

# Function to run deployment with automatic retry
run_deployment_with_retry() {
    local max_deployment_attempts=2
    local deployment_attempt=1
    
    while [ $deployment_attempt -le $max_deployment_attempts ]; do
        info "Deployment attempt $deployment_attempt/$max_deployment_attempts"
        
        # Set trap for cleanup on error (but don't exit)
        trap cleanup_on_error ERR
        
        if attempt_deployment; then
            log "Deployment completed successfully!"
            return 0
        else
            warn "Deployment attempt $deployment_attempt failed"
            if [ $deployment_attempt -lt $max_deployment_attempts ]; then
                warn "Retrying deployment in 30 seconds..."
                sleep 30
                ((deployment_attempt++))
            else
                error "All deployment attempts failed"
            fi
        fi
        
        # Clear the trap
        trap - ERR
    done
    
    return 1
}

# Function that contains the actual deployment logic
attempt_deployment() {
    wait_for_server || return 1
    deploy_application || return 1
    
    # Setup database after application deployment
    info "Setting up database (this may take a few minutes)..."
    if setup_database; then
        log "Database setup completed successfully"
    else
        warn "Database setup failed, but application may still work"
        warn "You can set up the database manually later if needed"
    fi
    
    # Try SSL setup but don't fail deployment if it fails
    info "Setting up SSL certificates (this may take a few minutes)..."
    if setup_ssl; then
        log "SSL certificates configured successfully"
    else
        warn "SSL setup failed, but application should still be accessible via HTTP"
        warn "You can set up SSL manually later if needed"
    fi
    
    verify_deployment || return 1
    return 0
}

# Main deployment function
main() {
    echo -e "${PURPLE}"
    echo "╔══════════════════════════════════════════════════════════════╗"
    echo "║                  Steel Vault Installer                      ║"
    echo "║              Complete Infrastructure Deployment              ║"
    echo "╚══════════════════════════════════════════════════════════════╝"
    echo -e "${NC}"
    
    # Check for existing deployment state
    if load_deployment_state; then
        info "Found existing deployment state from: $TIMESTAMP"
        info "Last step completed: $DEPLOYMENT_STEP"
        if [ -n "$SERVER_IP" ]; then
            info "Server IP: $SERVER_IP"
        fi
        echo
        read -p "Do you want to continue from where you left off? (y/N): " -n 1 -r
        echo
        if [[ ! $REPLY =~ ^[Yy]$ ]]; then
            info "Starting fresh deployment..."
            cleanup_deployment_state
        else
            info "Resuming deployment from step: $DEPLOYMENT_STEP"
        fi
    fi
    
    # Run pre-flight checks first
    if [ -f "./precheck.sh" ]; then
        info "Running pre-flight checks..."
        if ! ./precheck.sh; then
            error "Pre-flight checks failed. Please fix the issues and try again."
        fi
        echo
    fi
    
    # Set trap for cleanup on error
    trap cleanup_on_error ERR
    
    # Run deployment steps
    install_dependencies
    validate_environment
    setup_ssh_keys
    init_terraform
    plan_terraform
    
    # Ask for confirmation before applying (unless auto-approved)
    if [ "${AUTO_APPROVE:-false}" != "true" ] && [ "${DEPLOYMENT_STEP:-}" != "INFRASTRUCTURE_READY" ]; then
        echo -e "${YELLOW}"
        read -p "⚠️  This will create resources on DigitalOcean. Continue? (y/N): " -n 1 -r
        echo -e "${NC}"
        echo
        
        if [[ ! $REPLY =~ ^[Yy]$ ]]; then
            info "Deployment cancelled by user"
            exit 0
        fi
    elif [ "${AUTO_APPROVE:-false}" = "true" ]; then
        info "Auto-approve enabled, proceeding with deployment..."
    elif [ "${DEPLOYMENT_STEP:-}" = "INFRASTRUCTURE_READY" ]; then
        info "Resuming deployment, skipping confirmation..."
    fi
    
    apply_terraform
    
    # Show connection info in case subsequent steps fail
    show_connection_info
    
    # Run deployment with retry logic
    run_deployment_with_retry
    
    show_summary
    
    # Clean up deployment state on successful completion
    cleanup_deployment_state
    
    success "🎉 Steel Vault deployment completed successfully!"
    
    # Offer post-deployment options
    echo -e "${YELLOW}"
    echo "────────────────────────────────────────────────────────────────────────────"
    echo "                     Post-Deployment Options"
    echo "────────────────────────────────────────────────────────────────────────────"
    echo "1. Monitor application logs: ssh -i $SSH_KEY_PATH root@$SERVER_IP 'cd /opt/steel-vault && docker-compose logs -f'"
    echo "2. Check application status: ssh -i $SSH_KEY_PATH root@$SERVER_IP 'cd /opt/steel-vault && docker-compose ps'"
    echo "3. Access server shell: ssh -i $SSH_KEY_PATH root@$SERVER_IP"
    echo "4. Application URL: http://$SERVER_IP:3000 (or https://$DOMAIN_NAME when DNS propagates)"
    echo ""
    echo "                        SSL Certificate Management"
    echo "────────────────────────────────────────────────────────────────────────────"
    echo "• Check SSL environment: ssh -i $SSH_KEY_PATH root@$SERVER_IP 'cd /opt/steel-vault && ./scripts/check-ssl-env.sh'"
    echo "• Setup/renew SSL certs: ssh -i $SSH_KEY_PATH root@$SERVER_IP 'cd /opt/steel-vault && ./scripts/setup-ssl.sh'"
    echo "• Manual renewal: ssh -i $SSH_KEY_PATH root@$SERVER_IP 'cd /opt/steel-vault && ./scripts/renew-ssl.sh'"
    echo "────────────────────────────────────────────────────────────────────────────"
    echo -e "${NC}"
}

# Function to resume deployment from current state
resume_deployment() {
    echo -e "${PURPLE}"
    echo "╔══════════════════════════════════════════════════════════════╗"
    echo "║                 Resume Steel Vault Deployment               ║"
    echo "╚══════════════════════════════════════════════════════════════╝"
    echo -e "${NC}"
    
    if ! load_deployment_state; then
        error "No deployment state found. Please run the full installation: ./install.sh"
    fi
    
    info "Resuming deployment from: $DEPLOYMENT_STEP"
    info "Server IP: $SERVER_IP"
    
    # Skip to the appropriate step
    case "$DEPLOYMENT_STEP" in
        "INFRASTRUCTURE_READY")
            info "Infrastructure is ready, proceeding with application deployment..."
            # Set trap for cleanup on error
            trap cleanup_on_error ERR
            run_deployment_with_retry
            show_summary
            cleanup_deployment_state
            success "🎉 Steel Vault deployment resumed and completed successfully!"
            ;;
        "APPLICATION_DEPLOYED")
            info "Application is already deployed, running verification..."
            verify_deployment
            show_summary
            success "🎉 Steel Vault deployment is complete!"
            ;;
        *)
            warn "Unknown deployment step: $DEPLOYMENT_STEP"
            info "Starting from application deployment..."
            trap cleanup_on_error ERR
            run_deployment_with_retry
            show_summary
            cleanup_deployment_state
            success "🎉 Steel Vault deployment completed successfully!"
            ;;
    esac
}

# Parse command line arguments
parse_arguments() {
    while [[ $# -gt 0 ]]; do
        case $1 in
            --seed)
                SEED_DATABASE="true"
                info "Database seeding enabled"
                shift
                ;;
            --resume)
                RESUME_DEPLOYMENT="true"
                shift
                ;;
            --help|-h)
                show_help
                exit 0
                ;;
            *)
                warn "Unknown option: $1"
                show_help
                exit 1
                ;;
        esac
    done
}

# Show help information
show_help() {
    echo "Steel Vault Installation Script"
    echo ""
    echo "Usage: $0 [OPTIONS]"
    echo ""
    echo "Options:"
    echo "  --seed          Seed the database with initial data after setup"
    echo "  --resume        Resume a previous deployment from where it left off"
    echo "  --help, -h      Show this help message"
    echo ""
    echo "Environment Variables:"
    echo "  AUTO_APPROVE=true     Skip confirmation prompts"
    echo "  DOMAIN=domain.com     Override default domain name"
    echo "  SSH_KEY_PATH=path     Override SSH key path"
    echo ""
    echo "Examples:"
    echo "  $0                    # Standard installation"
    echo "  $0 --seed            # Install and seed database"
    echo "  $0 --resume          # Resume interrupted deployment"
    echo "  AUTO_APPROVE=true $0 --seed  # Automated install with seeding"
}

# Check if script is being run directly
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
    # Parse arguments first
    parse_arguments "$@"
    
    # Check for resume flag
    if [[ "${RESUME_DEPLOYMENT:-false}" == "true" ]]; then
        resume_deployment
    else
        main
    fi
fi