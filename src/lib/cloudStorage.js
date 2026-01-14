import { S3Client } from '@aws-sdk/client-s3';

let s3Client = null;

export function getCloudProvider() {
  // Keep provider value as 's3' for backward compatibility
  return 's3';
}

export function getS3Client() {
  if (s3Client) return s3Client;

  // Prefer DigitalOcean Spaces env vars, fall back to legacy AWS vars for compatibility
  const accessKey = process.env.SPACES_ACCESS_KEY || process.env.AWS_ACCESS_KEY_ID;
  const secretKey = process.env.SPACES_SECRET_KEY || process.env.AWS_SECRET_ACCESS_KEY;
  const region = process.env.SPACES_REGION || process.env.AWS_REGION;
  const endpoint = process.env.SPACES_ENDPOINT || process.env.AWS_S3_ENDPOINT || undefined;

  const missing = [];
  if (!accessKey) missing.push('SPACES_ACCESS_KEY or AWS_ACCESS_KEY_ID');
  if (!secretKey) missing.push('SPACES_SECRET_KEY or AWS_SECRET_ACCESS_KEY');
  if (!region) missing.push('SPACES_REGION or AWS_REGION');

  if (missing.length > 0) {
    throw new Error(`Cloud storage credentials incomplete, missing: ${missing.join(', ')}`);
  }

  // Configure S3Client to work with DigitalOcean Spaces (S3-compatible).
  // - `endpoint` allows custom Spaces endpoint (SPACES_ENDPOINT)
  // - `forcePathStyle: true` ensures path-style addressing used by Spaces
  // - `signatureVersion: 'v4'` is ensured by the SDK (SigV4 used by default)
  s3Client = new S3Client({
    region,
    endpoint,
    credentials: {
      accessKeyId: accessKey,
      secretAccessKey: secretKey,
    },
    // spaces requires path-style addressing; set both common flags for compatibility
    forcePathStyle: true,
    s3ForcePathStyle: true,
    // signatureVersion is managed by the SDK (SigV4); kept here for clarity
    signatureVersion: 'v4',
  });

  return s3Client;
}

// Backward compatibility - some modules expect GCS storage getter
export function getGCSStorage() {
  return getS3Client();
}

export function getBucketName() {
  return process.env.SPACES_BUCKET || process.env.AWS_S3_BUCKET;
}

export function getCloudStorage() {
  return getS3Client();
}