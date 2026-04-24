#!/bin/bash

# Steel Vault Database Backup Script
# Runs via cron to create daily PostgreSQL backups
# Uploads to DigitalOcean Spaces (S3-compatible)

set -e

# Source .env.prod to get credentials (cron doesn't inherit container env vars)
# Use grep to safely extract just the S3 credentials
if [ ! -f /.env.prod ]; then
    echo "ERROR: /.env.prod not found. Cannot load credentials."
    exit 1
fi

# Extract credentials using grep (safer than sourcing entire file)
SPACES_ACCESS_KEY=$(grep '^SPACES_ACCESS_KEY=' /.env.prod | cut -d'=' -f2- | tr -d '\r')
SPACES_SECRET_KEY=$(grep '^SPACES_SECRET_KEY=' /.env.prod | cut -d'=' -f2- | tr -d '\r')

if [ -z "$SPACES_ACCESS_KEY" ] || [ -z "$SPACES_SECRET_KEY" ]; then
    echo "ERROR: S3 credentials not found in /.env.prod"
    exit 1
fi

# DigitalOcean Spaces credentials
export AWS_ACCESS_KEY_ID="${SPACES_ACCESS_KEY}"
export AWS_SECRET_ACCESS_KEY="${SPACES_SECRET_KEY}"

# Configuration
SPACES_ENDPOINT="https://blr1.digitaloceanspaces.com"
SPACES_BUCKET="${SPACES_BUCKET:-steelvault-bucket}"
SPACES_REGION="blr1"
AWS_CLI="/usr/bin/aws"
BACKUP_DIR="/tmp/db-backups"
DB_USER="${POSTGRES_USER:-postgres}"
DB_NAME="${POSTGRES_DB:-steelvault_prod}"
LOG_FILE="/var/log/db-backup.log"

TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="$BACKUP_DIR/steelvault_db_$TIMESTAMP.sql.gz"

# Create log entry function
log_message() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

log_message "Starting database backup..."

mkdir -p "$BACKUP_DIR"

# Dump and compress database
if pg_dump -U "$DB_USER" -d "$DB_NAME" 2>> "$LOG_FILE" | gzip > "$BACKUP_FILE"; then
    log_message "Database dump and compression completed"
    
    # Get backup size
    SIZE=$(du -h "$BACKUP_FILE" | cut -f1)
    log_message "Backup size: $SIZE"
    
    # Upload to DigitalOcean Spaces
    if $AWS_CLI s3 cp "$BACKUP_FILE" "s3://$SPACES_BUCKET/backups/" \
        --endpoint-url "$SPACES_ENDPOINT" \
        --region "$SPACES_REGION" 2>> "$LOG_FILE"; then
        
        log_message "✅ Backup uploaded to S3: s3://$SPACES_BUCKET/backups/steelvault_db_$TIMESTAMP.sql.gz"
        
        # Keep only last 3 local backups to save disk space
        log_message "Cleaning up old local backups (keeping last 3)..."
        ls -t "$BACKUP_DIR"/steelvault_db_*.sql.gz 2>/dev/null | tail -n +4 | xargs -r rm
        
        # List current backups
        log_message "Current local backups:"
        ls -lh "$BACKUP_DIR"/steelvault_db_*.sql.gz 2>/dev/null | awk '{print "  [" $9 "] " $5}' >> "$LOG_FILE" || log_message "  No local backups"
        
        log_message "✅ Database backup completed successfully"
        exit 0
    else
        log_message "❌ ERROR: Failed to upload backup to S3"
        exit 1
    fi
else
    log_message "❌ ERROR: Failed to dump database"
    rm -f "$BACKUP_FILE"
    exit 1
fi
