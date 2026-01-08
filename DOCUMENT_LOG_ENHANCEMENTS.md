# Document Log Enhancements - Implementation Guide

## Changes Made

### 1. Database Schema Updates (`prisma/schema.prisma`)

Added three new fields to `DocumentLog` model:

```prisma
packageId   BigInt?    // Link to ProjectPackage for folder grouping
signedUrl   String?    // Optional: cache signed URL with expiry
urlExpiry   DateTime?  // Track when signed URL expires
```

**Migration Applied**: `20260108101442_add_documentlog_fields`

---

### 2. API Enhancements (`src/app/api/document-logs/route.js`)

**Enhanced data retrieval** to include related project and client information:

```javascript
include: {
  project: {
    select: {
      name: true,
      projectNo: true,
      solProjectNo: true,
    },
  },
  client: {
    select: {
      name: true,
      companyName: true,
    },
  },
}
```

This provides context for each document log entry without additional API calls.

---

### 3. Document Log Page Improvements (`src/app/dashboard/documentlog/[id]/page.jsx`)

#### A. **Intelligent Folder/Submittal Detection**

Enhanced logic to extract folder names from storage paths:

- Detects `/packages/{submittal}/` patterns
- Identifies `design-drawings` folders
- Recognizes `transmittals` folders
- Falls back to extracting folder from path structure
- Handles `Uncategorized` for unstructured paths

#### B. **Folder Summary Card**

Added visual summary at top of page showing:

- All folders/submittals in the project
- File count per folder
- Total size per folder (in KB)
- Organized in responsive grid layout

#### C. **Improved Table Display**

- Changed "Size (bytes)" → "Size (KB)" with formatting
- Added "Submittal/Folder" column
- Files sorted by folder first, then by date
- Better date formatting

---

## How It Works

### Upload Flow:

1. **File Upload** → Worker processes upload → Stores in S3
2. **DocumentLog Created** → Records:
   - `storagePath`: Relative path (e.g., `clients/2/project-35/design-drawings/file.pdf`)
   - `packageId`: Optional link to package (if available)
   - `submittal`: Can be set explicitly or inferred from path

### Display Flow:

1. **Fetch all logs** for project ID
2. **Extract folder name** from:
   - Explicit `submittal` field
   - Path pattern matching
   - packageId lookup (future enhancement)
3. **Group by folder** for summary card
4. **Sort** by folder then date for organized table view

### Download Flow:

1. User clicks "Download"
2. Frontend calls `/api/gcs-signed-url?path={storagePath}`
3. API generates signed URL from S3 (valid for configured time)
4. XHR download with progress bar
5. File downloads to user's machine

---

## Folder/Submittal Detection Logic

### Priority Order:

1. **Explicit `submittal` field** (if set in database)
2. **Package pattern**: `/packages/{name}/` → extracts `name`
3. **Design drawings**: `/design-drawings/` → "Design Drawings"
4. **Transmittals**: `/transmittals/` → "Transmittals"
5. **Path extraction**: Takes second-to-last path segment
6. **Fallback**: "Uncategorized"

### Examples:

| Storage Path                                         | Detected Folder |
| ---------------------------------------------------- | --------------- |
| `clients/2/project-35/packages/Submittal-A/file.pdf` | Submittal-A     |
| `clients/2/project-35/design-drawings/file.pdf`      | Design Drawings |
| `clients/2/project-35/transmittals/file.pdf`         | Transmittals    |
| `clients/2/project-35/extras/file.pdf`               | extras          |
| `clients/2/file.pdf`                                 | Uncategorized   |

---

## Future Enhancements (Optional)

### 1. **Signed URL Caching**

Currently, signed URLs are generated on-demand. You can cache them:

```javascript
// In upload job or when creating DocumentLog:
const signedUrl = await cloudStorage.getSignedDownloadUrl(objectPath, {
  expiresIn: Number(process.env.SIGNED_URL_EXP_MIN || 4320) * 60, // 3 days
});

await prisma.documentLog.create({
  data: {
    // ... other fields
    signedUrl: signedUrl,
    urlExpiry: new Date(Date.now() + 4320 * 60 * 1000), // 3 days from now
  },
});
```

**Benefits**: Faster downloads, reduced S3 API calls  
**Trade-off**: URLs expire, need refresh logic

### 2. **Package-based Grouping**

Link documents to ProjectPackage for better organization:

```javascript
// When uploading with packageId:
await prisma.documentLog.create({
  data: {
    // ... other fields
    packageId: BigInt(packageId), // Link to ProjectPackage
  },
});

// Then query with package info:
const logs = await prisma.documentLog.findMany({
  include: {
    package: {
      select: { name: true, packageNumber: true },
    },
  },
});
```

### 3. **Submittal Management API**

Create dedicated endpoints for submittals:

```javascript
// GET /api/projects/[id]/submittals
// Returns list of unique submittals with file counts

// GET /api/projects/[id]/submittals/[name]
// Returns all files in that submittal
```

### 4. **Bulk Download**

Add "Download All" per folder:

```javascript
// Generate ZIP on-demand for a submittal
POST / api / projects / [id] / submittals / [name] / download;
// Returns job ID, polls for ZIP generation
```

---

## UI Features Added

### Folder Summary Card

Visual card showing all folders at a glance:

```
┌────────────────────────────────────────┐
│ Folders Summary                        │
├────────────────────────────────────────┤
│ ┌──────────┐ ┌──────────┐ ┌──────────┐│
│ │Design    │ │Submittal-│ │Transmit- ││
│ │Drawings  │ │A         │ │tals      ││
│ │15 files  │ │8 files   │ │3 files   ││
│ │2,340 KB  │ │1,250 KB  │ │850 KB    ││
│ └──────────┘ └──────────┘ └──────────┘│
└────────────────────────────────────────┘
```

### Table Improvements

- Better column names ("Size (KB)" vs "Size (bytes)")
- Formatted sizes with thousands separators
- Submittal/Folder column for easy identification
- Sorted by folder for grouped viewing

---

## Testing Checklist

### Basic Functionality

- [ ] Upload files to different folders
- [ ] View document log for a project
- [ ] Verify folder summary card displays correctly
- [ ] Check file counts match actual uploads
- [ ] Verify size calculations are correct

### Folder Detection

- [ ] Files in `/packages/` folders show package name
- [ ] Files in `/design-drawings/` show "Design Drawings"
- [ ] Files in `/transmittals/` show "Transmittals"
- [ ] Files in custom folders show folder name
- [ ] Uncategorized files handled gracefully

### Download Functionality

- [ ] Click download on any file
- [ ] Signed URL generated successfully
- [ ] Progress bar shows during download
- [ ] File downloads with correct name
- [ ] Works across different file types (PDF, DWG, ZIP)

### Edge Cases

- [ ] Project with no files shows empty state
- [ ] Project with single file displays correctly
- [ ] Project with many folders shows all in summary
- [ ] Very long folder names don't break layout
- [ ] Large files (>100MB) download without timeout

---

## Environment Variables

No new environment variables required. Existing configuration works:

```bash
# AWS S3 (already configured)
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
AWS_REGION=...
AWS_S3_BUCKET=...

# Signed URL expiry (optional, defaults to 3 days)
SIGNED_URL_EXP_MIN=4320
```

---

## Database Impact

**Migration**: Adds 3 nullable columns to `DocumentLog` table  
**Performance**: Minimal - new fields are optional and indexed-ready  
**Backwards Compatible**: Yes - existing queries work without changes

---

## Summary

✅ **Enhanced folder organization** - Clear visual grouping of documents  
✅ **Improved user experience** - Easy to find files by folder/submittal  
✅ **Better download UX** - Progress bars and proper file naming  
✅ **Future-ready** - Schema supports signed URL caching and package linking  
✅ **Zero breaking changes** - All existing functionality preserved

The document log now provides a **professional, organized view** of all project files grouped by folder/submittal, making it easy for users to find and download the documents they need.
