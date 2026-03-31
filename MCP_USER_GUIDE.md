# Steel Vault Database Query Tool - User Guide

## Overview

You now have access to query the Steel Vault PostgreSQL database directly using Claude AI. This document explains how to set it up and use it.

---

## What is This?

This is a **database query tool** that allows you to ask Claude questions about your Steel Vault data in plain English. Claude will automatically:

1. Understand your question
2. Generate the correct SQL query
3. Execute it against your database
4. Return and summarize the results

**Example:**
- You ask: *"How many projects are currently active?"*
- Claude generates and runs: `SELECT COUNT(*) FROM "Project" WHERE status = 'PLANNING'`
- Claude returns: *"You have 12 active projects in the PLANNING stage."*

---

## How It Works (Technical Explanation)

### Architecture

```
Your Claude Desktop (Any PC)
         ↓
    API Endpoint
         ↓
    MCP Server (Hosted on DigitalOcean)
         ↓
  PostgreSQL Database
```

### Security

✅ **Read-Only:** Only SELECT queries allowed  
✅ **Query Validation:** Dangerous keywords (DELETE, DROP, INSERT, etc.) are blocked  
✅ **Rate Limited:** Queries timeout after 30 seconds  
✅ **HTTP Encrypted:** Use HTTPS in production

---

## Setup Instructions

### Step 1: Prepare Claude Desktop

You need Claude Desktop (Claude Max or Pro subscription) on your computer.

- Download from: https://claude.ai/download

### Step 2: Create a New Conversation

1. Open Claude Desktop
2. Start a new conversation
3. Paste this instruction block:

```
You can query my Steel Vault database at: http://139.59.94.104:3001/execute

To query, make a POST request with:
- URL: http://139.59.94.104:3001/execute
- Headers: Content-Type: application/json
- Body: {"query": "YOUR_SQL_HERE"}

Available tables and key fields:

1. "User" - id, name, email, userType, clientId, createdAt
2. "Client" - id, name, companyName, email, totalProjects, activeProjects, completedProjects
3. "Project" - id, projectNo, solProjectNo, name, clientId, status, progress, startDate, endDate
4. "DocumentLog" - id, fileName, projectId, clientId, storagePath, uploadedAt, issueDate
5. "Upload" - id, filename, clientId, projectId, storagePath, createdAt
6. "ProjectDrawing" - id, drgNo, title, revision, projectId, clientId, status, issueDate
7. "ProjectPackage" - id, name, packagenumber, status, drawingCount, tentativedate
8. "ProjectRFI" - id, rfinumber, projectid, status, date, answer
9. "Job" - id, type, status, payload, result, createdAt

**IMPORTANT:** Only SELECT queries are allowed. No DELETE, UPDATE, INSERT, or DROP.

When I ask database questions, use this endpoint to fetch data and summarize it for me.
```

### Step 3: Start Asking Questions

Now you can ask Claude anything about your data:

✅ "How many users are in the system?"  
✅ "Show me all active projects for client ID 5"  
✅ "What's the total number of documents uploaded in the last month?"  
✅ "List all projects with their client names"  
✅ "How many drawings are in status APPROVED?"

---

## Example Queries

### Basic Count
**Question:** "How many clients do we have?"  
**Claude generates:** `SELECT COUNT(*) as total FROM "Client"`  
**Result:** You have 23 clients.

### Filter & Join
**Question:** "Show me all projects for client ABC Corp"  
**Claude generates:**
```sql
SELECT p.id, p.name, p.solProjectNo, p.status, p.progress
FROM "Project" p
JOIN "Client" c ON p.clientId = c.id
WHERE c.name = 'ABC Corp'
```
**Result:** Returns list of projects with status and progress.

### Aggregation
**Question:** "How many active projects does each client have?"  
**Claude generates:**
```sql
SELECT c.name, COUNT(p.id) as active_projects
FROM "Client" c
LEFT JOIN "Project" p ON c.id = p.clientId AND p.status = 'PLANNING'
GROUP BY c.id, c.name
```
**Result:** Summary table of client names and their project counts.

---

## Database Schema Reference

### Client Table
| Field | Type | Description |
|-------|------|-------------|
| id | Integer | Client ID |
| name | String | Client name |
| companyName | String | Company name |
| email | String | Contact email |
| totalProjects | Integer | Total project count |
| activeProjects | Integer | Currently active projects |

### Project Table
| Field | Type | Description |
|-------|------|-------------|
| id | BigInt | Project ID |
| projectNo | String | Project number |
| solProjectNo | String | SOL project number (unique) |
| name | String | Project name |
| clientId | Integer | Associated client ID |
| status | String | PLANNING, IN_PROGRESS, COMPLETED |
| progress | Decimal | Progress percentage (0-100) |
| startDate | Date | Project start date |
| endDate | Date | Project end date |

### User Table
| Field | Type | Description |
|-------|------|-------------|
| id | Integer | User ID |
| name | String | User name |
| email | String | User email (unique) |
| userType | String | User role/type |
| clientId | Integer | Associated client |
| createdAt | DateTime | Account creation date |

### DocumentLog Table
| Field | Type | Description |
|-------|------|-------------|
| id | Integer | Document ID |
| fileName | String | File name |
| projectId | BigInt | Associated project |
| clientId | Integer | Associated client |
| storagePath | String | File storage path |
| uploadedAt | DateTime | Upload timestamp |
| issueDate | Date | Document issue date |

### ProjectDrawing Table
| Field | Type | Description |
|-------|------|-------------|
| id | BigInt | Drawing ID |
| drgNo | String | Drawing number |
| title | String | Drawing title |
| revision | String | Revision number |
| projectId | BigInt | Associated project |
| status | String | VOID, SUSPENDED, ISSUED, APPROVED |
| issueDate | Date | Issue date |

---

## Limitations & Rules

### ✅ Allowed
- SELECT queries only
- Reading data from any table
- Complex joins and aggregations
- Filtering and sorting
- Counting and grouping

### ❌ Not Allowed
- DELETE operations
- INSERT operations
- UPDATE operations
- DROP operations
- Modifying schema

### Performance Notes
- Queries timeout after 30 seconds
- Results limited to 50 rows (add LIMIT if needed)
- Large aggregations may take time

---

## Troubleshooting

### "Error: getaddrinfo ENOTFOUND"
**Solution:** The server is temporarily unavailable. Try again in a few minutes.

### "Only SELECT queries allowed"
**Solution:** You tried to run INSERT/UPDATE/DELETE. Only SELECT queries are permitted.

### "Query timeout"
**Solution:** Your query is too complex or returning too much data. Try:
- Adding a WHERE clause to filter results
- Using LIMIT 50 to reduce results
- Splitting into multiple simpler queries

### "No results returned"
**Solution:** The data might not exist, or your filter is too strict. Try:
- Removing or loosening WHERE conditions
- Using LIKE for partial matches
- Checking exact spellings and case

---

## Common Questions

### Q: Is my data secure?
**A:** Yes. Only SELECT (read) operations are allowed. Your data cannot be modified or deleted.

### Q: Can I access this from my phone?
**A:** Yes, if Claude Desktop is available for your phone. The connection is through Claude's infrastructure.

### Q: What if I need a query that's not working?
**A:** Ask Claude to clarify the table structure and relationships. Claude has full schema knowledge and can debug.

### Q: Can I export the results?
**A:** Yes. Copy the results from Claude and paste into Excel, CSV, or any tool.

### Q: How often is the data updated?
**A:** Real-time. Any changes to the database are immediately reflected in queries.

---

## Support

For technical issues or questions:

1. **First:** Try rephrasing your question to Claude
2. **Then:** Check the schema reference above
3. **Finally:** Contact your Steel Vault administrator

---

## Quick Reference

**To get started:**
1. Open Claude Desktop
2. Paste the instruction block (from Step 2 above)
3. Ask your question
4. Claude returns results

**Example first question:**
> "How many total projects are in the system?"

**That's it!** You're ready to query your database.
