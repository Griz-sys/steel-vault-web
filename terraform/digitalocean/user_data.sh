#!/bin/bash

# Set up logging
exec > >(tee -a /var/log/user-data.log)
exec 2>&1
echo "$(date): Starting user-data script execution"

# Set GitHub token from template variable
export GITHUB_TOKEN="${github_token}"

# Ensure SSH service is properly configured and running
systemctl enable ssh
systemctl start ssh
systemctl status ssh

# Update system
apt-get update
apt-get upgrade -y

# Install required packages
apt-get install -y curl wget git unzip

# Install Docker (already included in docker-20-04 image, but ensure it's running)
systemctl enable docker
systemctl start docker

# Verify Docker is running
docker --version
systemctl is-active docker

# Install Docker Compose
curl -L "https://github.com/docker/compose/releases/latest/download/docker-compose-$(uname -s)-$(uname -m)" -o /usr/local/bin/docker-compose
chmod +x /usr/local/bin/docker-compose

# Create application directory
mkdir -p /opt/steel-vault
cd /opt/steel-vault

# Set up Docker login for GitHub Container Registry
# Note: GITHUB_TOKEN will be passed via environment variables from Terraform
if [ -n "$GITHUB_TOKEN" ]; then
    echo "$GITHUB_TOKEN" | docker login ghcr.io -u adimis-ai --password-stdin
    echo "GitHub Container Registry authentication successful" >> /var/log/user-data.log
else
    echo "WARNING: GITHUB_TOKEN not provided, manual authentication may be required" >> /var/log/user-data.log
fi

# Mount the volume
mkdir -p /mnt/steel-vault-data
echo '/dev/disk/by-id/scsi-0DO_Volume_${volume_name} /mnt/steel-vault-data ext4 defaults,nofail,discard 0 2' >> /etc/fstab

# Wait for volume to be available and mount it
sleep 10
mount -a

# Create directories for persistent data
mkdir -p /mnt/steel-vault-data/postgres
mkdir -p /mnt/steel-vault-data/nginx-ssl
mkdir -p /mnt/steel-vault-data/app-data

# Set permissions
chown -R 999:999 /mnt/steel-vault-data/postgres  # Postgres UID/GID in container
chmod 700 /mnt/steel-vault-data/postgres

# Clone the repository (you'll need to set up deployment keys or use a different method)
# git clone https://github.com/adimis-ai/steel-vault.git /opt/steel-vault

# For now, create a placeholder directory structure
# The actual deployment will be handled separately
echo "Steel Vault infrastructure provisioned successfully" > /opt/steel-vault/deployment.log
echo "Timestamp: $(date)" >> /opt/steel-vault/deployment.log

# Create a systemd service for automatic startup (optional)
cat > /etc/systemd/system/steel-vault.service << EOF
[Unit]
Description=Steel Vault Application
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
WorkingDirectory=/opt/steel-vault
ExecStart=/usr/local/bin/docker-compose -f docker-compose.prod.yml up -d
ExecStop=/usr/local/bin/docker-compose -f docker-compose.prod.yml down
TimeoutStartSec=0

[Install]
WantedBy=multi-user.target
EOF

# Enable the service (but don't start it yet, as we need the code deployed first)
# systemctl enable steel-vault.service

# Set up log rotation for Docker
cat > /etc/logrotate.d/docker << EOF
/var/lib/docker/containers/*/*.log {
  rotate 7
  daily
  compress
  missingok
  delaycompress
  copytruncate
}
EOF

# Set up basic monitoring and health checks
cat > /opt/steel-vault/health-check.sh << 'EOF'
#!/bin/bash
# Basic health check script
if docker-compose -f /opt/steel-vault/docker-compose.prod.yml ps | grep -q "Up"; then
    echo "$(date): Steel Vault is running" >> /var/log/steel-vault-health.log
else
    echo "$(date): Steel Vault is down" >> /var/log/steel-vault-health.log
fi
EOF

chmod +x /opt/steel-vault/health-check.sh

# Add health check to cron (runs every 5 minutes)
echo "*/5 * * * * root /opt/steel-vault/health-check.sh" >> /etc/crontab

# Install fail2ban for security
apt-get install -y fail2ban
systemctl enable fail2ban
systemctl start fail2ban

# Configure basic fail2ban for SSH
cat > /etc/fail2ban/jail.local << EOF
[sshd]
enabled = true
port = ssh
filter = sshd
logpath = /var/log/auth.log
maxretry = 3
bantime = 3600
EOF

systemctl restart fail2ban

# Set up automatic security updates
apt-get install -y unattended-upgrades
echo 'Unattended-Upgrade::Automatic-Reboot "false";' >> /etc/apt/apt.conf.d/50unattended-upgrades

# Create deployment script
cat > /opt/steel-vault/deploy.sh << 'EOF'
#!/bin/bash
set -e

echo "Starting Steel Vault deployment..."

# Pull latest images
docker-compose -f docker-compose.prod.yml pull

# Stop existing containers
docker-compose -f docker-compose.prod.yml down

# Start services
docker-compose -f docker-compose.prod.yml up -d

# Check if services are running
sleep 30
if docker-compose -f docker-compose.prod.yml ps | grep -q "Up"; then
    echo "Deployment successful!"
else
    echo "Deployment failed!"
    exit 1
fi
EOF

chmod +x /opt/steel-vault/deploy.sh

# Final verification and completion marker
echo "User data script completed successfully" >> /opt/steel-vault/deployment.log
echo "$(date): User-data script execution completed" >> /var/log/user-data.log

# Create a completion marker that the installer can check for
touch /opt/steel-vault/.setup-complete

# Restart SSH to ensure it's fully operational
systemctl restart ssh

echo "$(date): Setup complete, server ready for connections" >> /var/log/user-data.log