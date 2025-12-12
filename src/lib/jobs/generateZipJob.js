import archiver from 'archiver';
import { cloudStorage } from '../cloudStorageService.js';
import { getCloudProvider, getBucketName, getGCSStorage, getS3Client } from '../cloudStorage.js';
import { GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';

export async function handleGenerateZip(job, prisma) {
  const payload = job.payload || {};
  const objectPaths = Array.isArray(payload.objectPaths) ? payload.objectPaths : [];
  const zipName = payload.zipName || `transmittal-${job.id}.zip`;
  const provider = getCloudProvider();
  const envBucket = process.env.GCS_BUCKET || getBucketName();

  if (!objectPaths.length) throw new Error('No objectPaths provided for generate-zip');

  const first = objectPaths[0] || '';
  let bucket = envBucket || (first.startsWith('gs://') ? first.replace(/^gs:\/\/(.*?)\/.*$/, '$1') : null);
  if (!bucket) throw new Error('Cloud storage bucket/space not configured (set DO_BUCKET/DO_SPACE_NAME or GCS_BUCKET)');

  const destPath = (payload.destinationPath) || `transmittals/${payload.projectId || 'unknown'}/${zipName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

  // Use the cloudStorage write stream which handles both providers
  const writeStream = cloudStorage.createWriteStream(destPath, { resumable: false, contentType: 'application/zip' });

  const archive = archiver('zip', { zlib: { level: 6 } });
  archive.pipe(writeStream);

  for (const obj of objectPaths) {
    try {
      let path = String(obj || '');
      if (path.startsWith('gs://')) {
        const m = path.match(/^gs:\/\/(.*?)\/(.*)$/);
        if (m) {
          // override bucket if gs:// specified
          bucket = bucket || m[1];
          path = m[2];
        }
      }

      let remoteStream = null;
      if (provider === 'digitalocean') {
        const s3 = getS3Client();
        const key = path;
        const resp = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        remoteStream = resp.Body;
      } else {
        const storage = getGCSStorage();
        const file = storage.bucket(bucket).file(path);
        remoteStream = file.createReadStream();
      }

      const baseName = path.split('/').pop() || `file-${Date.now()}`;
      archive.append(remoteStream, { name: baseName });
    } catch (e) {
      console.warn('[generateZipJob] failed to include', obj, e?.message || e);
    }
  }

  const finalizePromise = new Promise((resolve, reject) => {
    writeStream.on('finish', resolve);
    writeStream.on('error', reject);
    archive.on('error', reject);
  });

  await archive.finalize();
  await finalizePromise;

  // Try to create DocumentLog entry with size metadata
  let record = null;
  try {
    // Give the cloud storage a moment to finalize the file
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    let size = 0;
    if (provider === 'digitalocean') {
      const s3 = getS3Client();
      const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: destPath }));
      size = Number(head.ContentLength || 0);
    } else {
      const storage = getGCSStorage();
      const destFile = storage.bucket(bucket).file(destPath);
      const [meta] = await destFile.getMetadata();
      size = Number(meta.size || 0);
    }

    const clientId = payload.clientId || (payload.clientId === 0 ? 0 : Number(payload.clientId) || 0);
    const projectId = payload.projectId || (payload.projectId === 0 ? 0 : Number(payload.projectId) || 0);

    record = await prisma.documentLog.create({ data: {
      fileName: zipName,
      clientId: clientId,
      projectId: projectId,
      storagePath: (provider === 'digitalocean' ? `s3://${bucket}/${destPath}` : `gs://${bucket}/${destPath}`),
      size: size,
      logType: payload.logType || 'TRANSMITTAL_ZIP',
    }});
  } catch (e) {
    console.error('[generateZipJob] failed to create DocumentLog:', {
      error: e?.message || String(e),
      code: e?.code,
      name: e?.name,
      stack: e?.stack?.split('\n')[0],
      provider,
      bucket,
      destPath,
      payload: {
        clientId: payload.clientId,
        projectId: payload.projectId,
        logType: payload.logType
      }
    });
  }

  function serializeForJson(value) {
    if (typeof value === 'bigint') return value.toString();
    if (Array.isArray(value)) return value.map(serializeForJson);
    if (value && typeof value === 'object') {
      const out = {};
      for (const k of Object.keys(value)) out[k] = serializeForJson(value[k]);
      return out;
    }
    return value;
  }

  return { storagePath: (provider === 'digitalocean' ? `s3://${bucket}/${destPath}` : `gs://${bucket}/${destPath}`), fileName: zipName, record: serializeForJson(record) };
}

