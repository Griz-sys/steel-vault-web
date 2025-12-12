#!/bin/bash

# Steel Vault Pre-flight Check Script
# This script validates the environment before running the main installer

# Don't exit on error immediately - we want to collect all issues
set +e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
PURPLE='\033[0;35m'
NC='\033[0m' # No Color

# Counters
PASS_COUNT=0
WARN_COUNT=0
FAIL_COUNT=0

# Functions
pass() {
    echo -e "${GREEN}✅ PASS${NC}: $1"
    ((PASS_COUNT++))
}

warn() {
    echo -e "${YELLOW}⚠️  WARN${NC}: $1"
    ((WARN_COUNT++))
}

fail() {
    echo -e "${RED}❌ FAIL${NC}: $1"
    ((FAIL_COUNT++))
}

info() {
    echo -e "${BLUE}ℹ️  INFO${NC}: $1"
}

header() {
    echo -e "${PURPLE}$1${NC}"
}

# Check if command exists
command_exists() {
    command -v "$1" >/dev/null 2>&1
}

# Check environment file
check_env_file() {
    header "Checking Environment Configuration..."
    
    if [ -f ".env.prod" ]; then
        pass "Environment file .env.prod exists"
        
        # Source the file
        set -a
        if source .env.prod 2>/dev/null; then
            pass "Successfully loaded environment variables"
        else
            fail "Failed to source .env.prod - check for syntax errors"
            return 1
        fi
        set +a
        
        # Check required variables
        required_vars=(
            "DO_TOKEN:DigitalOcean API Token"
            "DATABASE_URL:Database connection string"
            "NEXTAUTH_SECRET:NextAuth secret key"
            "NEXTAUTH_URL:NextAuth URL"
            "DO_ACCESS_KEY:DigitalOcean Spaces access key"
            "DO_SECRET_KEY:DigitalOcean Spaces secret key"
            "DO_BUCKET:DigitalOcean Spaces bucket name"
            "DO_REGION:DigitalOcean region"
            "WEB_IMAGE:Web application Docker image"
            "WORKER_IMAGE:Worker Docker image"
            "GITHUB_TOKEN:GitHub container registry token"
        )
        
        for var_info in "${required_vars[@]}"; do
            var_name=$(echo "$var_info" | cut -d: -f1)
            var_desc=$(echo "$var_info" | cut -d: -f2)
            
            if [ -n "${!var_name}" ]; then
                pass "$var_desc is set"
            else
                fail "$var_desc ($var_name) is not set"
            fi
        done
        
        # Check optional but recommended variables
        optional_vars=(
            "SSL_DOMAIN:SSL domain name"
            "SSL_EMAIL:SSL certificate email"
            "BUILTIN_ADMIN_EMAIL:Admin email"
            "BUILTIN_ADMIN_PASSWORD:Admin password"
        )
        
        for var_info in "${optional_vars[@]}"; do
            var_name=$(echo "$var_info" | cut -d: -f1)
            var_desc=$(echo "$var_info" | cut -d: -f2)
            
            if [ -n "${!var_name}" ]; then
                pass "$var_desc is set"
            else
                warn "$var_desc ($var_name) is not set - will use defaults"
            fi
        done
        
    else
        fail "Environment file .env.prod not found"
        info "Create .env.prod with all required variables"
        return 1
    fi
    
    echo
}

# Check system dependencies
check_dependencies() {
    header "Checking System Dependencies..."
    
    # Essential tools
    essential_tools=(
        "curl:HTTP client"
        "wget:File downloader"
        "git:Version control"
        "ssh:SSH client"
        "ssh-keygen:SSH key generator"
    )
    
    for tool_info in "${essential_tools[@]}"; do
        tool=$(echo "$tool_info" | cut -d: -f1)
        desc=$(echo "$tool_info" | cut -d: -f2)
        
        if command_exists "$tool"; then
            pass "$desc ($tool) is available"
        else
            fail "$desc ($tool) is not installed"
        fi
    done
    
    # Optional but recommended tools
    optional_tools=(
        "terraform:Infrastructure as Code"
        "doctl:DigitalOcean CLI"
        "docker:Container runtime"
    )
    
    for tool_info in "${optional_tools[@]}"; do
        tool=$(echo "$tool_info" | cut -d: -f1)
        desc=$(echo "$tool_info" | cut -d: -f2)
        
        if command_exists "$tool"; then
            pass "$desc ($tool) is available"
        else
            warn "$desc ($tool) not installed - will be installed automatically"
        fi
    done
    
    echo
}

# Check SSH configuration
check_ssh() {
    header "Checking SSH Configuration..."
    
    SSH_KEY_PATH="${SSH_KEY_PATH:-~/.ssh/id_rsa}"
    SSH_PUB_KEY_PATH="${SSH_PUB_KEY_PATH:-~/.ssh/id_rsa.pub}"
    
    if [ -f "$SSH_KEY_PATH" ] && [ -f "$SSH_PUB_KEY_PATH" ]; then
        pass "SSH key pair exists at $SSH_KEY_PATH"
        
        # Check if key is encrypted
        if grep -q "ENCRYPTED" "$SSH_KEY_PATH"; then
            warn "SSH key appears to be encrypted - may prompt for passphrase"
        else
            pass "SSH key is not encrypted"
        fi
        
        # Check permissions
        if [ "$(stat -c %a "$SSH_KEY_PATH")" = "600" ]; then
            pass "SSH private key has correct permissions (600)"
        else
            warn "SSH private key permissions should be 600"
        fi
        
    else
        warn "SSH key pair not found - will be generated automatically"
        info "Keys will be created at $SSH_KEY_PATH"
    fi
    
    echo
}

# Check DigitalOcean connectivity
check_digitalocean() {
    header "Checking DigitalOcean Connectivity..."
    
    if [ -n "$DO_TOKEN" ]; then
        # Test API access
        if command_exists curl; then
            response=$(curl -s -X GET \
                -H "Content-Type: application/json" \
                -H "Authorization: Bearer $DO_TOKEN" \
                "https://api.digitalocean.com/v2/account" 2>/dev/null || echo "error")
            
            if echo "$response" | grep -q '"account"'; then
                pass "DigitalOcean API token is valid"
                
                # Extract account info
                if command_exists jq; then
                    email=$(echo "$response" | jq -r '.account.email' 2>/dev/null || echo "unknown")
                    status=$(echo "$response" | jq -r '.account.status' 2>/dev/null || echo "unknown")
                    info "Account: $email (Status: $status)"
                fi
            else
                fail "DigitalOcean API token is invalid or API is unreachable"
            fi
        else
            warn "Cannot test DigitalOcean API - curl not available"
        fi
    else
        fail "DO_TOKEN not set - cannot test DigitalOcean connectivity"
    fi
    
    echo
}

# Check Docker images accessibility
check_docker_images() {
    header "Checking Docker Images..."
    
    if [ -n "$WEB_IMAGE" ] && [ -n "$WORKER_IMAGE" ]; then
        # Test if images are accessible (this is basic - actual pull test would be better)
        if [[ "$WEB_IMAGE" =~ ^ghcr\.io/ ]]; then
            pass "Web image uses GitHub Container Registry ($WEB_IMAGE)"
        else
            warn "Web image may not be publicly accessible ($WEB_IMAGE)"
        fi
        
        if [[ "$WORKER_IMAGE" =~ ^ghcr\.io/ ]]; then
            pass "Worker image uses GitHub Container Registry ($WORKER_IMAGE)"
        else
            warn "Worker image may not be publicly accessible ($WORKER_IMAGE)"
        fi
    else
        fail "Docker images not specified in environment"
    fi
    
    echo
}

# Check terraform files
check_terraform() {
    header "Checking Terraform Configuration..."
    
    terraform_dir="terraform/digitalocean"
    
    if [ -d "$terraform_dir" ]; then
        pass "Terraform directory exists"
        
        required_files=(
            "main.tf:Main configuration"
            "variables.tf:Variable definitions"
            "outputs.tf:Output definitions"
            "terraform.tf:Provider configuration"
        )
        
        for file_info in "${required_files[@]}"; do
            file=$(echo "$file_info" | cut -d: -f1)
            desc=$(echo "$file_info" | cut -d: -f2)
            
            if [ -f "$terraform_dir/$file" ]; then
                pass "$desc ($file) exists"
            else
                fail "$desc ($file) is missing"
            fi
        done
        
        # Check for user_data.sh
        if [ -f "$terraform_dir/user_data.sh" ]; then
            pass "User data script exists"
        else
            warn "User data script missing - server initialization may be incomplete"
        fi
        
    else
        fail "Terraform directory not found at $terraform_dir"
    fi
    
    echo
}

# Check Docker Compose configuration
check_docker_compose() {
    header "Checking Docker Compose Configuration..."
    
    if [ -f "docker-compose.prod.yml" ]; then
        pass "Production Docker Compose file exists"
        
        # Basic syntax check if docker-compose is available
        if command_exists docker-compose; then
            if docker-compose -f docker-compose.prod.yml config >/dev/null 2>&1; then
                pass "Docker Compose configuration is valid"
            else
                fail "Docker Compose configuration has syntax errors"
            fi
        else
            warn "Cannot validate Docker Compose syntax - docker-compose not available"
        fi
        
    else
        fail "Production Docker Compose file (docker-compose.prod.yml) not found"
    fi
    
    if [ -d "nginx" ]; then
        pass "Nginx configuration directory exists"
    else
        warn "Nginx configuration directory not found"
    fi
    
    echo
}

# Show summary
show_summary() {
    echo -e "${PURPLE}"
    echo "======================================"
    echo "    Pre-flight Check Summary"
    echo "======================================"
    echo -e "${NC}"
    
    echo -e "${GREEN}✅ Passed: $PASS_COUNT${NC}"
    echo -e "${YELLOW}⚠️  Warnings: $WARN_COUNT${NC}"
    echo -e "${RED}❌ Failed: $FAIL_COUNT${NC}"
    echo
    
    if [ $FAIL_COUNT -eq 0 ]; then
        if [ $WARN_COUNT -eq 0 ]; then
            echo -e "${GREEN}🎉 All checks passed! You're ready to deploy.${NC}"
            echo -e "${GREEN}Run: ./install.sh${NC}"
        else
            echo -e "${YELLOW}⚠️  Some warnings found, but deployment can proceed.${NC}"
            echo -e "${YELLOW}Review warnings above and run: ./install.sh${NC}"
        fi
    else
        echo -e "${RED}❌ Critical issues found! Please fix them before deploying.${NC}"
        echo -e "${RED}Address the failed checks above before running ./install.sh${NC}"
        return 1
    fi
    
    echo
}

# Main function
main() {
    echo -e "${PURPLE}"
    echo "╔══════════════════════════════════════════════════════════════╗"
    echo "║              Steel Vault Pre-flight Check                   ║"
    echo "║           Validating Deployment Environment                  ║"
    echo "╚══════════════════════════════════════════════════════════════╝"
    echo -e "${NC}"
    echo
    
    # Run all checks (don't exit on individual failures)
    check_env_file || true
    check_dependencies || true
    check_ssh || true  
    check_digitalocean || true
    check_docker_images || true
    check_terraform || true
    check_docker_compose || true
    
    # Show summary and return appropriate exit code
    show_summary
}

# Run the checks
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
    main "$@"
fi