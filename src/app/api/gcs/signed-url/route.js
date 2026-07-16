import { NextResponse } from 'next/server';
import { cloudStorage } from '@/lib/cloudStorageService';
import { getBucketName } from '@/lib/cloudStorage';
import { guardRequest } from '@/lib/apiGuard';

const BUCKET_NAME = getBucketName();

export async function POST(req) {
  const { blocked } = await guardRequest(req);
  if (blocked) return blocked;

  try {
    if (!BUCKET_NAME) return NextResponse.json({ error: 'Cloud storage bucket not configured' }, { status: 500 });

    const body = await req.json();
    const { path, action = 'read', expiresSeconds = 300 } = body || {};
    if (!path) return NextResponse.json({ error: 'path is required' }, { status: 400 });

    let url;
    if (action === 'write') {
      const result = await cloudStorage.getSignedUploadUrl(path, {
        expiresIn: expiresSeconds
      });
      url = result.uploadUrl;
    } else {
      url = await cloudStorage.getSignedDownloadUrl(path, {
        expiresIn: expiresSeconds
      });
    }

    return NextResponse.json({ url });
  } catch (err) {
    console.error('Error creating signed url', err);
    return NextResponse.json({ error: err.message || 'failed' }, { status: 500 });
  }
}
