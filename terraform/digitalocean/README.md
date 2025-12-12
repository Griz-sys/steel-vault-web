# Steel Vault - DigitalOcean Infrastructure

This directory contains Terraform configuration files to provision the complete DigitalOcean infrastructure for Steel Vault.

## Resources Configuration

### Resources Created by Terraform
- **Droplet**: Main application server with Docker pre-installed
- **Volume**: Persistent block storage for database and application data
- **Domain & DNS**: Domain registration and A records (only if doesn't exist)
- **VPC**: Virtual Private Cloud for network isolation
- **Firewall**: Security rules for HTTP/HTTPS/SSH access
- **Project**: Organizes all resources under a DigitalOcean project

### Existing Resources Used (Not Created)
- **SSH Key**: Uses existing SSH key `steelvault` (fingerprint: `df:48:14:8b:e1:12:c0:7d:b9:09:fb:fd:54:ea:d7:3e`)
- **SSL Certificate**: Uses existing certificate `steel-vault-certificate-v1` (fingerprint: `a1c0f20f6441bb337d2f411d5cd26d4af3fd3ea3`)
- **Spaces Bucket**: Uses existing bucket `steelvault-bucket` (from .env.prod configuration)

## Prerequisites

1. **DigitalOcean Account**: Ensure you have a DigitalOcean account with API access
2. **Terraform**: Install Terraform (>= 1.0)
3. **Existing Resources**: Ensure the following resources exist in your DigitalOcean account:
   - SSH key named `steelvault`
   - SSL certificate named `steel-vault-certificate-v1`
   - Spaces bucket `steelvault-bucket` in `blr1` region

## Setup Instructions

### 1. Configure Variables

Create a `terraform.tfvars` file from the example:

```bash
cp terraform.tfvars.example terraform.tfvars
```

Edit `terraform.tfvars` and set your DigitalOcean token:

```hcl
do_token = "dop_v1_your_actual_token_here"
```

### 2. Initialize Terraform

```bash
terraform init
```

### 3. Plan the Deployment

```bash
terraform plan
```

### 4. Apply the Configuration

```bash
terraform apply
```

### 5. Get Connection Information

After successful deployment, Terraform will output:
- Droplet IP address
- SSH connection command
- Bucket information

## Configuration Details

### Default Settings

- **Region**: `blr1` (Bangalore)
- **Droplet Size**: `s-2vcpu-4gb` (2 vCPUs, 4GB RAM)
- **Volume Size**: `50GB`
- **Domain**: `steel-vault.com`
- **Bucket**: `steelvault-bucket`

### Security Features

- **Firewall**: Configured for HTTP (80), HTTPS (443), and SSH (22) access
- **VPC**: Private networking with isolated IP range
- **fail2ban**: Automatic IP blocking for failed SSH attempts
- **SSH Key Authentication**: Password authentication disabled

### Monitoring & Maintenance

- **Health Checks**: Automated service monitoring every 5 minutes
- **Log Rotation**: Docker logs automatically rotated
- **Security Updates**: Unattended upgrades for security patches
- **Systemd Service**: Auto-restart capabilities for the application

## Post-Deployment Steps

### 1. Connect to Your Droplet

```bash
ssh root@YOUR_DROPLET_IP
```

### 2. Deploy Your Application

The droplet comes with a deployment directory at `/opt/steel-vault`. You'll need to:

1. Upload your Docker Compose file and environment variables
2. Run the deployment script:
   ```bash
   cd /opt/steel-vault
   ./deploy.sh
   ```

### 3. SSL Certificate Setup

The infrastructure is ready for SSL certificates. Use Let's Encrypt with certbot:

```bash
# Install certbot
apt-get install -y certbot python3-certbot-nginx

# Get certificate
certbot --nginx -d steel-vault.com -d www.steel-vault.com
```

## Resource Management

### Avoiding Duplicate Resources

The Terraform configuration includes data sources to check for existing resources:

- **Domain**: Will not create if `steel-vault.com` already exists
- **Spaces Bucket**: Will not create if `steelvault-bucket` already exists
- **SSH Key**: Uses lifecycle rules to prevent recreation

### Scaling Options

To scale your infrastructure:

1. **Vertical Scaling**: Change `droplet_size` in variables
2. **Storage Scaling**: Increase `volume_size` (requires manual resize)
3. **Multi-Region**: Duplicate configuration with different regions

## Troubleshooting

### Common Issues

1. **SSH Key Issues**: Ensure your public key exists at `~/.ssh/id_rsa.pub`
2. **Domain Issues**: Domain must be available for registration or already owned
3. **Token Permissions**: Ensure your DO token has full access permissions

### Logs and Monitoring

- **Deployment Logs**: `/opt/steel-vault/deployment.log`
- **Health Check Logs**: `/var/log/steel-vault-health.log`
- **System Logs**: `journalctl -u steel-vault.service`

## Cost Optimization

- **Droplet**: ~$24/month (s-2vcpu-4gb)
- **Volume**: ~$5/month (50GB)
- **Spaces**: ~$5/month (250GB included)
- **Total**: ~$34/month (excluding bandwidth)

## Cleanup

To destroy all resources:

```bash
terraform destroy
```

**Warning**: This will permanently delete all provisioned resources!

## Support

For issues related to this Terraform configuration, check:
1. Terraform plan output for configuration errors
2. DigitalOcean dashboard for resource status
3. Droplet logs for deployment issues

## Security Considerations

- Regular security updates are automated
- SSH access is key-based only
- Firewall rules restrict access to necessary ports
- VPC provides network isolation
- fail2ban protects against brute force attacks