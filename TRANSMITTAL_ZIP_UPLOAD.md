# Transmittal ZIP Upload Architecture

## Overview

This document describes the refactored transmittal publish flow where the complete ZIP file (with folder structure) is uploaded to S3 instead of uploading individual files.

## Previous Architecture

- **Download**: Client-side ZIP generation with folder structure → Download via `saveAs()`
- **Publish**: Individual file uploads to S3 → Server-side ZIP generation → DocumentLog entries

## New Architecture

- **Download**: Client-side ZIP generation with folder structure → Download via `saveAs()` (unchanged)
- **Publish**: Client-side ZIP generation with folder structure → Upload ZIP to S3 → DocumentLog entry with ZIP storagePath

## Key Changes

### 1. Extracted ZIP Generation Logic

Created a reusable function `generateZipWithDrawings()` that:

- Creates a root "Drawing" folder
- Organizes drawings into category folders:
  - "Shop Drawings" (Category A)
  - "Erection Drawings" (Category G)
  - "Part Drawings" (Category W)
  - "Other Drawings" (fallback)
- Groups extras and models by file extension
- Includes transmittal PDF and Excel logs
- Optionally includes Complete Log if enabled
- Returns a ZIP blob ready for download or upload

### 2. Refactored handlePublish Flow

#### Old Flow:

```
1. Upsert drawings to ProjectDrawing table
2. Upload individual PDF files to S3 (design-drawings folder)
3. Collect storagePaths
4. Enqueue generate-zip job (server-side)
5. Poll for ZIP completion
6. Create DocumentLog entry
```

#### New Flow:

```
1. Upsert drawings to ProjectDrawing table (metadata only)
2. Generate PDF and Excel logs
3. Generate ZIP with folder structure (client-side)
4. Upload ZIP to S3 (transmittals folder)
5. Poll for upload completion
6. Create DocumentLog entry with ZIP storagePath
```

### 3. Storage Path Structure

```
clients/{clientId}/project-{projectId}/transmittals/{zipName}.zip
```

Example:

```
clients/123/project-456/transmittals/080125_ProjectName_DrawingTransmittalLog.zip
```

### 4. ZIP Contents

```
Drawing/
├── Shop Drawings/
│   ├── A-001.pdf
│   ├── A-002.pdf
│   └── ...
├── Erection Drawings/
│   ├── G-001.pdf
│   ├── G-002.pdf
│   └── ...
├── Part Drawings/
│   ├── W-001.pdf
│   ├── W-002.pdf
│   └── ...
├── DWG/
│   ├── model1.dwg
│   └── ...
├── STEP/
│   ├── part1.step
│   └── ...
├── 080125_ProjectName_DrawingTransmittalLog.pdf
├── 080125_ProjectName_DrawingTransmittalLog.xlsx
└── 080125_ProjectName_DrawingCompleteLog.xlsx (optional)
```

## Benefits

### 1. Consistency

- The ZIP downloaded and the ZIP uploaded to S3 are identical
- Users see the same folder structure whether downloading or accessing from S3

### 2. Simplicity

- Single artifact (ZIP) instead of multiple individual files
- Easier to manage, share, and archive
- Clear audit trail with one DocumentLog entry per transmittal

### 3. Performance

- Reduced number of S3 uploads (1 ZIP vs N individual files)
- Faster publish process
- Less network overhead

### 4. Metadata Preservation

- Individual file names are still saved in ProjectDrawing table
- ZIP storagePath saved in DocumentLog
- Full traceability maintained

## Database Schema

### ProjectDrawing Table

Stores metadata about individual drawings:

```sql
- id: BigInt (primary key)
- projectId: BigInt (foreign key)
- packageId: BigInt (optional, foreign key)
- drgNo: String
- category: String
- revision: String
- fileName: String[] (array of PDF file names)
- issueDate: DateTime
- createdAt: DateTime
```

### DocumentLog Table

Stores the uploaded ZIP artifact:

```sql
- id: BigInt (primary key)
- projectId: BigInt (foreign key)
- packageId: BigInt (optional, foreign key)
- storagePath: String (path to ZIP in S3)
- signedUrl: String (optional, pre-signed download URL)
- urlExpiry: DateTime (optional, expiry of signed URL)
- fileType: String ("Transmittal ZIP")
- logType: String ("TRANSMITTAL")
- createdAt: DateTime
```

## API Flow

### 1. Publish Button Click

```javascript
handlePublish() →
  generateZipWithDrawings(pdfBlob, excelBlob) →
  uploadToGCSBackgroundJob(zipFile, options) →
  /api/jobs/enqueue (type: "upload")
```

### 2. Background Job Processing

```javascript
Worker → uploadJob →
  S3.PutObjectCommand(zipFile) →
  DocumentLog.create(storagePath) →
  Job completed
```

### 3. Download from DocumentLog

```javascript
DocumentLog page →
  /api/s3/sign (storagePath) →
  S3.getSignedUrl() →
  Download ZIP
```

## Testing Checklist

- [ ] Publish transmittal with drawings only
- [ ] Publish transmittal with drawings + extras
- [ ] Publish transmittal with drawings + models
- [ ] Publish transmittal with Complete Log enabled
- [ ] Verify ZIP folder structure matches expectation
- [ ] Verify ZIP uploaded to correct S3 path (transmittals/)
- [ ] Verify DocumentLog entry created with storagePath
- [ ] Verify ProjectDrawing entries created with file metadata
- [ ] Download ZIP from DocumentLog and verify contents
- [ ] Test email notification with ZIP storagePath
- [ ] Test with empty transmittal (no drawings)
- [ ] Test with special characters in project/ZIP name
- [ ] Verify CORS configuration allows ZIP downloads

## CORS Configuration

Ensure S3 bucket has proper CORS configuration:

```json
[
  {
    "AllowedOrigins": ["http://localhost:3000", "https://yourdomain.com"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag", "Content-Length"],
    "MaxAgeSeconds": 3600
  }
]
```

Apply using:

```bash
aws s3api put-bucket-cors --bucket steel-vault-prod --cors-configuration file://s3-cors-config.json
```

## Migration Notes

### Backward Compatibility

- Old DocumentLog entries with individual file paths remain valid
- New entries will use transmittals/ folder
- Both patterns can coexist during transition

### Cleanup

- Old server-side generate-zip job can be removed once verified
- Individual file upload logic in handlePublish removed
- generateZipJob.js in worker can be deprecated

## Troubleshooting

### ZIP Upload Fails

- Check AWS credentials (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY)
- Verify bucket name (AWS_S3_BUCKET=steel-vault-prod)
- Check worker logs for job processing errors
- Verify transmittals/ folder has write permissions

### ZIP Download Fails with CORS Error

- Apply CORS configuration to S3 bucket
- Verify allowed origins include your domain
- Check browser console for specific CORS error
- Ensure signed URL hasn't expired (600s default)

### ZIP Missing Files

- Check that all files in storeDrawings have attachedPdfs
- Verify approvedExtras and approvedModels arrays
- Check browser console for ZIP generation warnings
- Verify file sizes don't exceed memory limits

### DocumentLog Entry Not Created

- Check worker logs for job completion
- Verify upload job succeeded before DocumentLog creation
- Check database connection in worker
- Verify projectId and clientId are valid

## Future Enhancements

1. **Progress Tracking**: Show detailed progress during ZIP generation and upload
2. **Chunked Upload**: For very large ZIPs, use S3 multipart upload
3. **Compression Level**: Allow users to choose ZIP compression level
4. **Preview**: Show ZIP contents before publish
5. **Versioning**: Track multiple versions of the same transmittal
6. **Batch Operations**: Publish multiple transmittals at once

---

**Last Updated**: January 8, 2026  
**Author**: GitHub Copilot  
**Status**: Implemented, ready for testing
