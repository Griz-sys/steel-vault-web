# Cloud Storage Configuration

This application supports two cloud storage providers:

1. **Google Cloud Storage (GCS)** - Default
2. **DigitalOcean Spaces** - S3-compatible storage

## Switching Between Providers

Set the `NEXT_PUBLIC_CLOUD_PROVIDER` environment variable to control which provider to use:

```bash
# Use DigitalOcean Spaces
NEXT_PUBLIC_CLOUD_PROVIDER=digitalocean

# Use Google Cloud Storage (default)
NEXT_PUBLIC_CLOUD_PROVIDER=gcs
# or leave unset
```

## DigitalOcean Spaces Configuration

When using DigitalOcean Spaces, set the following environment variables:

```bash
NEXT_PUBLIC_CLOUD_PROVIDER=digitalocean
DO_ACCESS_KEY=your_digitalocean_access_key
DO_SECRET_KEY=your_digitalocean_secret_key
DO_REGION=nyc3  # or your preferred region
DO_ENDPOINT=https://nyc3.digitaloceanspaces.com  # match your region
DO_BUCKET=your-space-name  # your DigitalOcean Space name
```

Alternative bucket name environment variable:
```bash
DO_SPACE_NAME=your-space-name  # alternative to DO_BUCKET
```

### Setting up DigitalOcean Spaces

1. Create a DigitalOcean Space in your preferred region
2. Generate API keys (access key and secret key) from the DigitalOcean control panel
3. Set the environment variables as shown above
4. Ensure CORS is properly configured on your Space if you need browser uploads

## Google Cloud Storage Configuration

When using GCS (default), set the following environment variables:

```bash
GCS_BUCKET=your-gcs-bucket-name
GCS_PROJECT_ID=your-project-id
GCS_PRIVATE_KEY_ID=your-private-key-id
GCS_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nyour-private-key\n-----END PRIVATE KEY-----\n"
GCS_CLIENT_EMAIL=your-service-account@your-project.iam.gserviceaccount.com
GCS_CLIENT_ID=your-client-id
GCS_CLIENT_X509_CERT_URL=https://www.googleapis.com/robot/v1/metadata/x509/your-service-account%40your-project.iam.gserviceaccount.com
```

Alternative: Use a full JSON credentials object:
```bash
# Base64 encoded JSON or raw JSON
GOOGLE_APPLICATION_CREDENTIALS_JSON=your-base64-encoded-json-or-raw-json
# or
GCS_CREDENTIALS_JSON=your-base64-encoded-json-or-raw-json
```

## Implementation Details

The application uses a cloud storage abstraction layer (`src/lib/cloudStorageService.js`) that provides unified methods for both providers:

- `exists(objectPath)` - Check if file exists
- `uploadStream(objectPath, stream, options)` - Upload from stream
- `uploadBuffer(objectPath, buffer, options)` - Upload from buffer
- `getSignedUploadUrl(objectPath, options)` - Get signed upload URL
- `getSignedDownloadUrl(objectPath, options)` - Get signed download URL
- `deleteObject(objectPath)` - Delete object
- `createWriteStream(objectPath, options)` - Create write stream

## File Structure

All uploaded files maintain the same path structure regardless of the storage provider:

```
clients/{clientId}-{clientName}/
  {projectId}-{projectName}/
    packages/{packageName}/
      {timestamp}_{filename}
```

## Migration Between Providers

To migrate from one provider to another:

1. Set up the new provider's environment variables
2. Update `NEXT_PUBLIC_CLOUD_PROVIDER` to the new provider
3. Migrate existing files using your preferred method (manual copy, scripts, etc.)
4. Update any hardcoded references to the old provider in your database

## Scripts

The `scripts/clear_storage.js` script supports both providers and will automatically detect which one to use based on your environment variables.

## Error Handling

The abstraction layer handles provider-specific errors and normalizes them. Both providers support:

- File existence checks
- Signed URL generation
- Stream uploads
- Buffer uploads
- File deletion

## CORS Configuration

If you need to upload files directly from the browser, ensure CORS is properly configured:

### DigitalOcean Spaces CORS
Configure CORS in your DigitalOcean Space settings to allow your domain and the necessary methods (GET, PUT, POST, DELETE).

### Google Cloud Storage CORS
Use `gsutil` to configure CORS:

```bash
gsutil cors set cors-config.json gs://your-bucket-name
```

Where `cors-config.json` contains your CORS configuration.