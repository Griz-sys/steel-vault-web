#!/usr/bin/env node

/**
 * Test script to verify cloud storage configuration
 * Usage: node scripts/test-cloud-storage.js
 */

import { cloudStorage } from '../src/lib/cloudStorageService.js';
import { getCloudProvider, getBucketName } from '../src/lib/cloudStorage.js';

async function testCloudStorage() {
  try {
    const provider = getCloudProvider();
    const bucketName = getBucketName();
    
    console.log(`Testing ${provider} cloud storage...`);
    console.log(`Bucket name: ${bucketName}`);
    
    if (!bucketName) {
      console.error('❌ Bucket name not configured');
      process.exit(1);
    }

    // Test 1: Upload a small test file
    console.log('\n1. Testing file upload...');
    const testPath = `test-${Date.now()}.txt`;
    const testContent = `Hello from ${provider} at ${new Date().toISOString()}`;
    
    await cloudStorage.uploadBuffer(testPath, Buffer.from(testContent, 'utf8'), {
      contentType: 'text/plain'
    });
    console.log('✅ Upload successful');

    // Test 2: Check file existence
    console.log('\n2. Testing file existence check...');
    const exists = await cloudStorage.exists(testPath);
    if (exists) {
      console.log('✅ File exists');
    } else {
      console.log('❌ File not found');
    }

    // Test 3: Generate signed download URL
    console.log('\n3. Testing signed download URL...');
    const downloadUrl = await cloudStorage.getSignedDownloadUrl(testPath, {
      expiresIn: 300 // 5 minutes
    });
    console.log(`✅ Generated download URL: ${downloadUrl.substring(0, 100)}...`);

    // Test 4: Generate signed upload URL
    console.log('\n4. Testing signed upload URL...');
    const { uploadUrl } = await cloudStorage.getSignedUploadUrl(`test-upload-${Date.now()}.txt`, {
      contentType: 'text/plain',
      expiresIn: 300
    });
    console.log(`✅ Generated upload URL: ${uploadUrl.substring(0, 100)}...`);

    // Test 5: Clean up - delete test file
    console.log('\n5. Cleaning up...');
    await cloudStorage.deleteObject(testPath);
    console.log('✅ Test file deleted');

    console.log(`\n🎉 All tests passed for ${provider}!`);
    
  } catch (error) {
    console.error('\n❌ Test failed:', error.message);
    console.error('Stack:', error.stack);
    process.exit(1);
  }
}

// Check if required environment variables are set
function checkEnvironment() {
  const provider = getCloudProvider();
  console.log(`Provider: ${provider}`);
  
  if (provider === 'digitalocean') {
    const required = ['DO_ACCESS_KEY', 'DO_SECRET_KEY', 'DO_REGION', 'DO_ENDPOINT'];
    const missing = required.filter(env => !process.env[env]);
    
    if (missing.length > 0) {
      console.error(`❌ Missing DigitalOcean environment variables: ${missing.join(', ')}`);
      console.error('Required: DO_ACCESS_KEY, DO_SECRET_KEY, DO_REGION, DO_ENDPOINT, DO_BUCKET');
      process.exit(1);
    }
    
    if (!process.env.DO_BUCKET && !process.env.DO_SPACE_NAME) {
      console.error('❌ Missing DO_BUCKET or DO_SPACE_NAME');
      process.exit(1);
    }
  } else {
    // GCS
    if (!process.env.GCS_BUCKET) {
      console.error('❌ Missing GCS_BUCKET');
      process.exit(1);
    }
    
    const hasJsonCreds = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON || process.env.GCS_CREDENTIALS_JSON;
    const hasIndividualCreds = process.env.GCS_PRIVATE_KEY && process.env.GCS_CLIENT_EMAIL && process.env.GCS_PROJECT_ID;
    
    if (!hasJsonCreds && !hasIndividualCreds) {
      console.error('❌ Missing GCS credentials');
      console.error('Provide either:');
      console.error('  - GOOGLE_APPLICATION_CREDENTIALS_JSON or GCS_CREDENTIALS_JSON');
      console.error('  - GCS_PRIVATE_KEY, GCS_CLIENT_EMAIL, and GCS_PROJECT_ID');
      process.exit(1);
    }
  }
}

console.log('🧪 Cloud Storage Configuration Test');
console.log('===================================');

checkEnvironment();
testCloudStorage();