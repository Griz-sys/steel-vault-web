# Documentation Index

This folder contains documentation for the Steel Vault project. Use this guide to find what you need.

## 📋 Essential Documentation

### **→ [PRODUCTION_SETUP.md](PRODUCTION_SETUP.md)** ⭐ START HERE

**Most Important:** Complete, current production setup and deployment guide.

- Full architecture overview
- Docker Compose configuration
- Database setup and backups
- SSL/HTTPS configuration
- Email setup (ZeptoMail)
- User management
- Deployment procedures
- Troubleshooting guide
- Backup & restore procedures

**Use this document to:**

- Set up production from scratch
- Understand current infrastructure
- Deploy updates
- Restore from backups
- Troubleshoot issues

---

### [local-setup.md](local-setup.md)

Local development environment setup (for developers).

- Prerequisites
- Repository cloning
- Dependency installation
- Database setup
- Running development server
- pgAdmin access
- Seeding database

**Use this document to:**

- Set up your local development environment
- Run the app locally with Docker
- Connect to local database

---

## 📚 Application Architecture

### [worker.md](worker.md)

Background job processing system documentation.

- Worker service architecture
- Job claiming flow
- Database Job model
- Job handlers (Excel parsing, conflict validation, etc.)
- Error handling and retry logic

**Use this document to:**

- Understand background job processing
- Implement new job handlers
- Troubleshoot background jobs

---

## 🗂️ Project Management

### [jira-tickets.md](jira-tickets.md)

JIRA issue tracking and sprint planning.

### [roadmap.md](roadmap.md)

Product roadmap and planned features.

---

## ❌ Deprecated / Archived

The following documents are outdated and have been superseded by **PRODUCTION_SETUP.md**:

- `DEPLOYMENT.md` - Old deployment guide (replaced by PRODUCTION_SETUP.md)
- `deployment0126.md` - Incomplete deployment notes (replaced by PRODUCTION_SETUP.md)
- `deploymnet_new.md` - Incomplete/typo-ridden (replaced by PRODUCTION_SETUP.md)
- `CLOUD_STORAGE.md` - Old cloud storage config (replaced by PRODUCTION_SETUP.md)
- `ard.md` - Historical v1→v2 migration document (completed, archived)

**If you're looking for production setup info, use PRODUCTION_SETUP.md instead.**

---

## 🎯 Quick Navigation by Task

| Task                                      | Document                                                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **Set up production system from scratch** | [PRODUCTION_SETUP.md](PRODUCTION_SETUP.md)                                                       |
| **Deploy code updates**                   | [PRODUCTION_SETUP.md - Deployment & Updates section](PRODUCTION_SETUP.md#deployment--updates)    |
| **Restore from database backup**          | [PRODUCTION_SETUP.md - Backup & Restore section](PRODUCTION_SETUP.md#backup--restore-procedures) |
| **Fix broken system**                     | [PRODUCTION_SETUP.md - Troubleshooting section](PRODUCTION_SETUP.md#troubleshooting)             |
| **Renew SSL certificate**                 | [PRODUCTION_SETUP.md - SSL Configuration section](PRODUCTION_SETUP.md#ssltls-configuration)      |
| **Set up local development**              | [local-setup.md](local-setup.md)                                                                 |
| **Understand background jobs**            | [worker.md](worker.md)                                                                           |
| **View product plans**                    | [roadmap.md](roadmap.md)                                                                         |
| **Check project status**                  | [jira-tickets.md](jira-tickets.md)                                                               |

---

## 📝 Document Status

| Document            | Status     | Last Updated | Next Review                 |
| ------------------- | ---------- | ------------ | --------------------------- |
| PRODUCTION_SETUP.md | ✅ Current | Apr 20, 2026 | When infrastructure changes |
| local-setup.md      | ✅ Current | (Previous)   | When dependencies change    |
| worker.md           | ✅ Current | (Previous)   | When job system changes     |
| jira-tickets.md     | ✅ Current | (Previous)   | Continuously updated        |
| roadmap.md          | ✅ Current | (Previous)   | Each sprint                 |

---

## ⚠️ Important Notes

1. **Never delete database volumes** in production: `docker compose down -v` will permanently delete all data
2. **Always have backups** before making infrastructure changes
3. **Test all changes** in development first
4. **Document changes** as you make them
5. **Verify SSL certificates** don't expire (renew automatically at 2 AM daily)
6. **Monitor backups** run daily at 3 AM and upload to DigitalOcean Spaces

---

**For questions about infrastructure, consult PRODUCTION_SETUP.md first. It contains the authoritative reference for all setup details.**
