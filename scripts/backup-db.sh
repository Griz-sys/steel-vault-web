#!/bin/bash

# Steel Vault Database Backup Script
# Runs via cron to create daily PostgreSQL backups

set -e

# Configuration
BACKUP_DIR="/backups"
DB_USER="${POSTGRES_USER:-postgres}"
DB_NAME="${POSTGRES_DB:-steelvault_prod}"
BACKUP_FILE="$BACKUP_DIR/backup_$(date +%Y%m%d_%H%M%S).sql"
BACKUP_FILE_GZ="$BACKUP_FILE.gz"
LOG_FILE="/var/log/db-backup.log"
RETENTION_DAYS=7

# Create log entry
log_message() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" | tee -a "$LOG_FILE"
}

# Ensure backup directory exists
mkdir -p "$BACKUP_DIR"

log_message "Starting database backup..."

# Create backup
if pg_dump -U "$DB_USER" -d "$DB_NAME" > "$BACKUP_FILE" 2>> "$LOG_FILE"; then
    log_message "Database dump completed successfully"
    
    # Compress the backup
    if gzip "$BACKUP_FILE" 2>> "$LOG_FILE"; then
        log_message "Backup compressed: $BACKUP_FILE_GZ"
        
        # Get size
        SIZE=$(du -h "$BACKUP_FILE_GZ" | cut -f1)
        log_message "Backup size: $SIZE"
        
        # Cleanup old backups (keep last 7 days)
        log_message "Cleaning up backups older than $RETENTION_DAYS days..."
        find "$BACKUP_DIR" -name "backup_*.sql.gz" -mtime +$RETENTION_DAYS -delete
        
        # List current backups
        log_message "Current backups:"
        ls -lh "$BACKUP_DIR"/backup_*.sql.gz 2>/dev/null | awk '{print "[" $9 "] " $5}' >> "$LOG_FILE" || log_message "No backups found"
        
        log_message "Database backup completed successfully"
        exit 0
    else
        log_message "ERROR: Failed to compress backup"
        rm -f "$BACKUP_FILE"
        exit 1
    fi
else
    log_message "ERROR: Failed to dump database"
    rm -f "$BACKUP_FILE"
    exit 1
fi
