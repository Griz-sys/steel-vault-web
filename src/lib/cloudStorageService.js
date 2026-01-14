import { 
  S3Client,
  PutObjectCommand, 
  GetObjectCommand, 
  HeadObjectCommand, 
  DeleteObjectCommand 
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getS3Client, getBucketName } from './cloudStorage.js';
import { Readable, PassThrough } from 'stream';
import { pipeline } from 'stream/promises';

export class CloudStorageService {
  constructor() {
    this.provider = 's3'; // Uses S3-compatible provider (DigitalOcean Spaces)
    this.bucketName = getBucketName();
    this._initialized = !!this.bucketName;
  }

  _ensureInitialized() {
    if (!this._initialized) {
      throw new Error('Storage bucket environment variable (SPACES_BUCKET) is not set');
    }
  }

  async exists(objectPath) {
    this._ensureInitialized();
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
  }

  async uploadStream(objectPath, stream, options = {}) {
    const { contentType = 'application/octet-stream', metadata = {} } = options;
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
      Metadata: metadata,
    }));
  }

  async uploadBuffer(objectPath, buffer, options = {}) {
    const { contentType = 'application/octet-stream', metadata = {} } = options;
    const s3 = getS3Client();
    
    await s3.send(new PutObjectCommand({
      Bucket: this.bucketName,
      Key: objectPath,
      Body: buffer,
      ContentType: contentType,
      Metadata: metadata,
    }));
  }

  async getMetadata(objectPath) {
    const s3 = getS3Client();
    const response = await s3.send(new HeadObjectCommand({
      Bucket: this.bucketName,
      Key: objectPath,
    }));
    
    return {
      size: response.ContentLength,
      contentType: response.ContentType,
      metadata: response.Metadata,
      lastModified: response.LastModified,
    };
  }

  async downloadToBuffer(objectPath) {
    const s3 = getS3Client();
    const response = await s3.send(new GetObjectCommand({
      Bucket: this.bucketName,
      Key: objectPath,
    }));
    
    // Convert stream to buffer
    const chunks = [];
    for await (const chunk of response.Body) {
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async downloadStream(objectPath) {
    const s3 = getS3Client();
    const response = await s3.send(new GetObjectCommand({
      Bucket: this.bucketName,
      Key: objectPath,
    }));
    
    return response.Body;
  }

  async getSignedUploadUrl(objectPath, options = {}) {
    const { 
      contentType = 'application/octet-stream', 
      expiresIn = Number(process.env.SIGNED_URL_EXP_MIN || 4320) * 60 // Convert minutes to seconds
    } = options;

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
  }

  async getSignedDownloadUrl(objectPath, options = {}) {
    const { expiresIn = Number(process.env.SIGNED_URL_EXP_MIN || 4320) * 60 } = options; // Convert minutes to seconds

    const s3 = getS3Client();
    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: objectPath,
    });
    
    return await getSignedUrl(s3, command, { 
      expiresIn 
    });
  }

  async deleteObject(objectPath) {
    const s3 = getS3Client();
    await s3.send(new DeleteObjectCommand({
      Bucket: this.bucketName,
      Key: objectPath
    }));
  }

  createWriteStream(objectPath, options = {}) {
    const { contentType = 'application/octet-stream' } = options;

    // For S3, return a pass-through stream that collects data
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
        passThrough.emit('finish');
      } catch (error) {
        passThrough.emit('error', error);
      }
    });

    return passThrough;
  }
}

// Lazy singleton instance - only create when accessed
let _cloudStorageInstance = null;

export function getCloudStorage() {
  if (!_cloudStorageInstance) {
    _cloudStorageInstance = new CloudStorageService();
  }
  return _cloudStorageInstance;
}

// Export getter for backward compatibility
export const cloudStorage = new Proxy({}, {
  get(target, prop) {
    const instance = getCloudStorage();
    if (typeof instance[prop] === 'function') {
      return instance[prop].bind(instance);
    }
    return instance[prop];
  }
});

// Helper functions for backward compatibility
export async function uploadToCloud(objectPath, data, options = {}) {
  const storage = getCloudStorage();
  if (Buffer.isBuffer(data)) {
    return await storage.uploadBuffer(objectPath, data, options);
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
