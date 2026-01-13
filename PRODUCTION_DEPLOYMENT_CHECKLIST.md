# Production Deployment Checklist (Direct Droplet Deployment)

This document outlines the steps needed to deploy the recent fixes to production on a DigitalOcean droplet.

## Changes Made

1. **Created Job table** - Required for background job processing
2. **Fixed `/api/clients` route** - Now handles schema variations gracefully
3. **Fixed CloudStorageService** - Made initialization lazy to prevent startup errors

## Files Changed

- `src/lib/cloudStorageService.js` - Lazy initialization
- `src/app/api/clients/route.js` - Schema-aware queries
- `scripts/create-job-table.js` - Database migration script (dev)
- `scripts/migrate-job-table.js` - Production migration script

## Deployment Steps

### 1. Database Migration (CRITICAL - Do this first!)

**On your production droplet**, run the migration script to create the Job table:

```bash
# SSH into production server
ssh user@your-production-server

# Navigate to project directory (usually /opt/steel-vault)
cd /opt/steel-vault  # or wherever your app is deployed

# Make sure you're using the production environment
export NODE_ENV=production
# Or load from .env file
source .env.prod  # if you have one

# Run the migration
node scripts/migrate-job-table.js
```

### 2. Code Deployment

1. **Commit your changes locally:**
   ```bash
   git add .
   git commit -m "Fix: Add Job table migration, fix clients API, lazy-load CloudStorageService"
   ```

2. **Push to repository:**
   ```bash
   git push origin your-branch-name
   ```

3. **Ask your developer to:**
   - Review the changes
   - Merge to main/master branch

4. **Deploy on production droplet:**
   ```bash
   # SSH into production server
   ssh user@your-production-server
   
   # Navigate to project directory
   cd /opt/steel-vault
   
   # Pull latest code from repository
   git pull origin main  # or master, depending on your branch
   
   # Install/update dependencies if needed
   npm install
   
   # Generate Prisma client
   npx prisma generate
   
   # Build the Next.js application
   npm run build
   ```

### 3. Restart Services

**If using PM2 (recommended):**

```bash
# Restart the web application
pm2 restart steel-vault-web  # or whatever your PM2 app name is

# Start/restart the worker process
pm2 restart steel-vault-worker  # or start if it doesn't exist
# OR if starting for the first time:
pm2 start npm --name "steel-vault-worker" -- run start:worker

# Save PM2 configuration
pm2 save

# Check status
pm2 status
pm2 logs steel-vault-worker --lines 50
```

**If using systemd:**

```bash
# Restart web service
sudo systemctl restart steel-vault-web

# Restart worker service
sudo systemctl restart steel-vault-worker

# Check status
sudo systemctl status steel-vault-web
sudo systemctl status steel-vault-worker
```

**If running directly with npm:**

```bash
# Stop existing processes (find and kill)
ps aux | grep "node.*worker"
kill <PID>

ps aux | grep "next start"
kill <PID>

# Start web application
npm run start &

# Start worker in background
npm run start:worker &
```

### 4. Verify Deployment

1. **Check worker is running:**
   ```bash
   # If using PM2
   pm2 logs steel-vault-worker --lines 50
   
   # If using systemd
   sudo journalctl -u steel-vault-worker -n 50
   
   # Check process
   ps aux | grep "node.*worker"
   ```

2. **Check web service:**
   ```bash
   # If using PM2
   pm2 logs steel-vault-web --lines 50
   
   # If using systemd
   sudo journalctl -u steel-vault-web -n 50
   ```

3. **Test the API:**
   ```bash
   curl http://localhost:3000/api/clients
   curl http://localhost:3000/api/health
   ```

4. **Test Excel upload** in the UI to verify jobs are processing

## Setting Up Worker as PM2 Service (If Not Already Done)

If the worker isn't set up yet, here's how to configure it:

```bash
# Create PM2 ecosystem file (optional but recommended)
cat > ecosystem.config.js << 'EOF'
module.exports = {
  apps: [
    {
      name: 'steel-vault-web',
      script: 'npm',
      args: 'run start',
      cwd: '/opt/steel-vault',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production'
      },
      error_file: './logs/web-error.log',
      out_file: './logs/web-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      merge_logs: true,
      autorestart: true,
      max_memory_restart: '1G'
    },
    {
      name: 'steel-vault-worker',
      script: 'npm',
      args: 'run start:worker',
      cwd: '/opt/steel-vault',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production'
      },
      error_file: './logs/worker-error.log',
      out_file: './logs/worker-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      merge_logs: true,
      autorestart: true,
      max_memory_restart: '512M'
    }
  ]
};
EOF

# Start both services
pm2 start ecosystem.config.js

# Save PM2 configuration
pm2 save

# Setup PM2 to start on system boot
pm2 startup
# Follow the instructions it gives you
```

## Important Notes

### Worker Service
- The worker must run continuously in the background
- PM2 is recommended for process management (auto-restart, logging, etc.)
- Worker polls the database every 2 seconds (configurable via `JOB_POLL_INTERVAL_MS`)
- Worker logs should be monitored for errors

### Environment Variables
Make sure these are set in your production environment:
- `DATABASE_URL` - Database connection string
- `AWS_S3_BUCKET` - S3 bucket name (optional, but required for file uploads)
- `AWS_ACCESS_KEY_ID` - AWS credentials
- `AWS_SECRET_ACCESS_KEY` - AWS credentials
- `NODE_ENV=production` - Set to production mode

### Database Migration
- **MUST be run before deploying code changes**
- The Job table is required for the worker to function
- Migration is idempotent (safe to run multiple times)

## Rollback Plan

If something goes wrong:

1. **Revert code:**
   ```bash
   cd /opt/steel-vault
   git checkout <previous-commit-hash>
   npm install
   npx prisma generate
   npm run build
   pm2 restart steel-vault-web steel-vault-worker
   ```

2. **Check logs:**
   ```bash
   pm2 logs --lines 100
   # or
   tail -f /opt/steel-vault/logs/*.log
   ```

## Post-Deployment

After successful deployment:

1. Monitor worker logs: `pm2 logs steel-vault-worker`
2. Test Excel upload functionality in the UI
3. Verify packages dropdown is working
4. Check that jobs are being processed (check database: `SELECT * FROM "Job" ORDER BY "createdAt" DESC LIMIT 5;`)

## Support

If you encounter issues:
- Check worker logs: `pm2 logs steel-vault-worker --lines 100`
- Check web logs: `pm2 logs steel-vault-web --lines 100`
- Verify Job table exists: Connect to DB and run `SELECT * FROM "Job" LIMIT 1;`
- Check if worker process is running: `pm2 status` or `ps aux | grep worker`
