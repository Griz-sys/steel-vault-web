#!/usr/bin/env node
/*
  scripts/clear_storage.js

  Usage (PowerShell):
    # For GCS:
    $env:GOOGLE_APPLICATION_CREDENTIALS='C:\path\to\cred.json';
    $env:GCS_BUCKET='your-bucket';
    # For DigitalOcean:
    $env:NEXT_PUBLIC_CLOUD_PROVIDER='digitalocean';
    $env:DO_ACCESS_KEY='your-key';
    $env:DO_SECRET_KEY='your-secret';
    $env:DO_BUCKET='your-space';
    # Common:
    $env:CONFIRM='YES';
    $env:CLEAR_GCS='true';
    $env:CLEAR_DB='true';
    node scripts/clear_storage.js

  Safety: must set CONFIRM=YES and set CLEAR_GCS and/or CLEAR_DB to 'true'.
*/

const { Storage } = require('@google-cloud/storage');
const { S3Client, ListObjectsV2Command, DeleteObjectsCommand } = require('@aws-sdk/client-s3');
const { PrismaClient } = require('@prisma/client');
const { getCloudProvider, getGCSStorage, getS3Client, getBucketName } = require('../src/lib/cloudStorage.js');

async function main() {
  const CONFIRM = String(process.env.CONFIRM || '').toUpperCase();
  const doGcs = String(process.env.CLEAR_GCS || '').toLowerCase() === 'true';
  const doDb = String(process.env.CLEAR_DB || '').toLowerCase() === 'true';

  if (CONFIRM !== 'YES') {
    console.error('Safety check: set CONFIRM=YES to proceed. Exiting.');
    process.exit(1);
  }

  if (!doGcs && !doDb) {
    console.error('Nothing to do. Set CLEAR_GCS=true and/or CLEAR_DB=true. Exiting.');
    process.exit(1);
  }

  if (doGcs) {
    const bucketName = getBucketName();
    const provider = getCloudProvider();
    if (!bucketName) {
      console.error('Cloud storage bucket not set; cannot clear storage.');
      process.exit(1);
    }

    console.log(`Connecting to ${provider} bucket: ${bucketName}`);
    
    if (provider === 'digitalocean') {
      const s3 = getS3Client();
      
      // List and delete objects from DigitalOcean Spaces
      const listCommand = new ListObjectsV2Command({
        Bucket: bucketName,
        MaxKeys: 1000
      });
      
      const result = await s3.send(listCommand);
      const objects = result.Contents || [];
      console.log(`Found ${objects.length} objects in bucket ${bucketName}.`);
      
      if (objects.length === 0) {
        console.log('No objects to delete.');
      } else {
        const deleteParams = {
          Bucket: bucketName,
          Delete: {
            Objects: objects.map(obj => ({ Key: obj.Key }))
          }
        };
        
        await s3.send(new DeleteObjectsCommand(deleteParams));
        console.log(`Deleted ${objects.length} objects from ${provider}.`);
      }
    } else {
      const storage = getGCSStorage();
      const bucket = storage.bucket(bucketName);

    // list files
    const [files] = await bucket.getFiles({ autoPaginate: true });
    console.log(`Found ${files.length} objects in bucket ${bucketName}.`);
    if (files.length === 0) {
      console.log('No objects to delete.');
    } else {
      for (const file of files) {
        try {
          console.log(`Deleting gs://${bucketName}/${file.name}`);
          await file.delete();
        } catch (err) {
          console.error(`Failed to delete ${file.name}:`, err.message || err);
        }
      }
      console.log('GCS cleanup complete.');
    }
  }

  if (doDb) {
    console.log('Connecting to database and clearing documentLog table...');
    const prisma = new PrismaClient();
    try {
      // use deleteMany to avoid raw SQL on providers that restrict TRUNCATE
      const deleted = await prisma.documentLog.deleteMany({});
      console.log(`Deleted ${deleted.count} rows from documentLog.`);
    } catch (err) {
      console.error('Failed to clear documentLog via Prisma:', err.message || err);
    } finally {
      await prisma.$disconnect();
    }
  }

  console.log('Done.');
}

main().catch((err) => {
  console.error('Script failed:', err);
  process.exit(1);
});
