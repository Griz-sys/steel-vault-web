#!/usr/bin/env node
/*
  scripts/clear_storage.js

  Usage (PowerShell):
    # For DigitalOcean Spaces (S3-compatible):
    $env:SPACES_ACCESS_KEY='your-key';
    $env:SPACES_SECRET_KEY='your-secret';
    $env:SPACES_BUCKET='your-bucket';
    $env:SPACES_REGION='nyc3';
    # Common:
    $env:CONFIRM='YES';
    $env:CLEAR_S3='true';
    $env:CLEAR_DB='true';
    node scripts/clear_storage.js

  Safety: must set CONFIRM=YES and set CLEAR_S3 and/or CLEAR_DB to 'true'.
*/

const { S3Client, ListObjectsV2Command, DeleteObjectsCommand } = require('@aws-sdk/client-s3');
const { PrismaClient } = require('@prisma/client');
const { getS3Client, getBucketName } = require('../src/lib/cloudStorage.js');

async function main() {
  const CONFIRM = String(process.env.CONFIRM || '').toUpperCase();
  const doS3 = String(process.env.CLEAR_S3 || '').toLowerCase() === 'true';
  const doDb = String(process.env.CLEAR_DB || '').toLowerCase() === 'true';

  if (CONFIRM !== 'YES') {
    console.error('Safety check: set CONFIRM=YES to proceed. Exiting.');
    process.exit(1);
  }

  if (!doS3 && !doDb) {
    console.error('Nothing to do. Set CLEAR_S3=true and/or CLEAR_DB=true. Exiting.');
    process.exit(1);
  }

  if (doS3) {
    const bucketName = getBucketName();
    if (!bucketName) {
      console.error('Storage bucket not set (SPACES_BUCKET or AWS_S3_BUCKET); cannot clear storage.');
      process.exit(1);
    }

    console.log(`Connecting to S3 bucket: ${bucketName}`);
    
    const s3 = getS3Client();
    
    // List and delete objects from S3
    let continuationToken = undefined;
    let totalDeleted = 0;
    
    do {
      const listCommand = new ListObjectsV2Command({
        Bucket: bucketName,
        MaxKeys: 1000,
        ContinuationToken: continuationToken
      });
      
      const result = await s3.send(listCommand);
      const objects = result.Contents || [];
      
      if (objects.length === 0) {
        console.log('No more objects to delete.');
        break;
      }
      
      console.log(`Found ${objects.length} objects in bucket ${bucketName}.`);
      
      const deleteParams = {
        Bucket: bucketName,
        Delete: {
          Objects: objects.map(obj => ({ Key: obj.Key })),
          Quiet: false
        }
      };
      
      const deleteResult = await s3.send(new DeleteObjectsCommand(deleteParams));
      const deleted = deleteResult.Deleted?.length || 0;
      totalDeleted += deleted;
      console.log(`Deleted ${deleted} objects from S3.`);
      
      continuationToken = result.NextContinuationToken;
    } while (continuationToken);
    
    console.log(`S3 cleanup complete. Total deleted: ${totalDeleted}`);
  }

  if (doDb) {
    console.log('Clearing database tables...');
    const prisma = new PrismaClient();
    try {
      // Delete in order to respect foreign key constraints
      await prisma.documentLog.deleteMany({});
      console.log('Deleted all DocumentLog entries.');
      
      await prisma.upload.deleteMany({});
      console.log('Deleted all Upload entries.');
      
      await prisma.job.deleteMany({});
      console.log('Deleted all Job entries.');
      
      console.log('Database cleanup complete.');
    } catch (err) {
      console.error('Database cleanup failed:', err.message || err);
    } finally {
      await prisma.$disconnect();
    }
  }

  console.log('All cleanup complete.');
}

main().catch(err => {
  console.error('Script failed:', err);
  process.exit(1);
});
