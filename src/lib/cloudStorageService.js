import { 
  getCloudProvider, 
  getGCSStorage, 
  getS3Client, 
  getBucketName 
} from './cloudStorage.js';
import { 
  PutObjectCommand, 
  GetObjectCommand, 
  HeadObjectCommand, 
  DeleteObjectCommand 
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Readable, PassThrough } from 'stream';
import { pipeline } from 'stream/promises';

export class CloudStorageService {
  constructor() {
    this.provider = getCloudProvider();
    this.bucketName = getBucketName();
  }

  async exists(objectPath) {
    if (this.provider === 'digitalocean') {
      const s3 = getS3Client();
      try {
        await s3.send(new HeadObjectCommand({
          Bucket: this.bucketName,
          Key: objectPath
        }));
        return true;
      } catch (error) {
        if (error.name === 'NotFound' || error.$metadata?.httpStatusCode === 404) {
          return false;
        }
        throw error;
      }
    } else {
      const storage = getGCSStorage();
      const bucket = storage.bucket(this.bucketName);
      const file = bucket.file(objectPath);
      const [exists] = await file.exists();
      return exists;
    }
  }

  async uploadStream(objectPath, stream, options = {}) {
    const { contentType = 'application/octet-stream', resumable = false } = options;

    if (this.provider === 'digitalocean') {
      const s3 = getS3Client();
      
      // For S3, we need to collect the stream data first
      const chunks = [];
      const readableStream = Readable.from(stream);
      
      for await (const chunk of readableStream) {
        chunks.push(chunk);
      }
      
      const buffer = Buffer.concat(chunks);
      
      await s3.send(new PutObjectCommand({
        Bucket: this.bucketName,
        Key: objectPath,
        Body: buffer,
        ContentType: contentType,
      }));
    } else {
      const storage = getGCSStorage();
      const bucket = storage.bucket(this.bucketName);
      const file = bucket.file(objectPath);
      
      const writeStream = file.createWriteStream({
        resumable,
        contentType,
      });
      
      await pipeline(stream, writeStream);
    }
  }

  async uploadBuffer(objectPath, buffer, options = {}) {
    const { contentType = 'application/octet-stream' } = options;

    if (this.provider === 'digitalocean') {
      const s3 = getS3Client();
      await s3.send(new PutObjectCommand({
        Bucket: this.bucketName,
        Key: objectPath,
        Body: buffer,
        ContentType: contentType,
      }));
    } else {
      const storage = getGCSStorage();
      const bucket = storage.bucket(this.bucketName);
      const file = bucket.file(objectPath);
      
      const stream = Readable.from(buffer);
      const writeStream = file.createWriteStream({
        resumable: false,
        contentType,
      });
      
      await pipeline(stream, writeStream);
    }
  }

  async getSignedUploadUrl(objectPath, options = {}) {
    const { 
      contentType = 'application/octet-stream', 
      expiresIn = 600 // 10 minutes in seconds
    } = options;

    if (this.provider === 'digitalocean') {
      const s3 = getS3Client();
      const command = new PutObjectCommand({
        Bucket: this.bucketName,
        Key: objectPath,
        ContentType: contentType,
      });
      
      const url = await getSignedUrl(s3, command, { 
        expiresIn 
      });
      
      return {
        uploadUrl: url,
        objectPath,
        contentType
      };
    } else {
      const storage = getGCSStorage();
      const bucket = storage.bucket(this.bucketName);
      const file = bucket.file(objectPath);
      
      const [url] = await file.getSignedUrl({
        version: 'v4',
        action: 'write',
        expires: Date.now() + expiresIn * 1000,
        contentType,
      });
      
      return {
        uploadUrl: url,
        objectPath,
        contentType
      };
    }
  }

  async getSignedDownloadUrl(objectPath, options = {}) {
    const { expiresIn = 600 } = options; // 10 minutes in seconds

    if (this.provider === 'digitalocean') {
      const s3 = getS3Client();
      const command = new GetObjectCommand({
        Bucket: this.bucketName,
        Key: objectPath,
      });
      
      return await getSignedUrl(s3, command, { 
        expiresIn 
      });
    } else {
      const storage = getGCSStorage();
      const bucket = storage.bucket(this.bucketName);
      const file = bucket.file(objectPath);
      
      const [url] = await file.getSignedUrl({
        action: 'read',
        expires: Date.now() + expiresIn * 1000,
      });
      
      return url;
    }
  }

  async deleteObject(objectPath) {
    if (this.provider === 'digitalocean') {
      const s3 = getS3Client();
      await s3.send(new DeleteObjectCommand({
        Bucket: this.bucketName,
        Key: objectPath
      }));
    } else {
      const storage = getGCSStorage();
      const bucket = storage.bucket(this.bucketName);
      const file = bucket.file(objectPath);
      await file.delete();
    }
  }

  createWriteStream(objectPath, options = {}) {
    const { contentType = 'application/octet-stream', resumable = false } = options;

    if (this.provider === 'digitalocean') {
      // For S3, we'll return a pass-through stream that collects data
      // and uploads when the stream ends
      const passThrough = new PassThrough();
      const chunks = [];

      passThrough.on('data', (chunk) => {
        chunks.push(chunk);
      });

      passThrough.on('end', async () => {
        try {
          const buffer = Buffer.concat(chunks);
          await this.uploadBuffer(objectPath, buffer, { contentType });
        } catch (error) {
          passThrough.emit('error', error);
        }
      });

      return passThrough;
    } else {
      const storage = getGCSStorage();
      const bucket = storage.bucket(this.bucketName);
      const file = bucket.file(objectPath);
      
      return file.createWriteStream({
        resumable,
        contentType,
      });
    }
  }
}

// Export singleton instance
export const cloudStorage = new CloudStorageService();

// Helper functions for backward compatibility
export async function uploadToCloud(objectPath, data, options = {}) {
  if (Buffer.isBuffer(data)) {
    return await cloudStorage.uploadBuffer(objectPath, data, options);
  } else if (data && typeof data.pipe === 'function') {
    return await cloudStorage.uploadStream(objectPath, data, options);
  } else {
    throw new Error('Data must be a Buffer or Stream');
  }
}

export async function getCloudSignedUrl(objectPath, action = 'read', options = {}) {
  if (action === 'write') {
    const result = await cloudStorage.getSignedUploadUrl(objectPath, options);
    return result.uploadUrl;
  } else {
    return await cloudStorage.getSignedDownloadUrl(objectPath, options);
  }
}

export async function checkCloudFileExists(objectPath) {
  return await cloudStorage.exists(objectPath);
}