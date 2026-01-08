import { S3Client } from '@aws-sdk/client-s3';

let s3Client = null;

export function getCloudProvider() {
  // Migrated to AWS S3
  return 's3';
}

export function getS3Client() {
  if (s3Client) return s3Client;

  const requiredEnvVars = ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_REGION'];
  const missing = requiredEnvVars.filter(env => !process.env[env]);
  
  if (missing.length > 0) {
    throw new Error(`AWS S3 credentials incomplete, missing: ${missing.join(', ')}`);
  }

  s3Client = new S3Client({
    region: process.env.AWS_REGION,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    },
  });

  return s3Client;
}

// Backward compatibility - getGCSStorage now returns S3Client
export function getGCSStorage() {
  return getS3Client();
}

export function getBucketName() {
  return process.env.AWS_S3_BUCKET;
}

export function getCloudStorage() {
  return getS3Client();
}