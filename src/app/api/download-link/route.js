import { NextResponse } from 'next/server';
import { cloudStorage } from '@/lib/cloudStorageService';
import { getBucketName } from '@/lib/cloudStorage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const path = searchParams.get('path');
    if (!path) {
      return NextResponse.json({ error: 'Missing file path' }, { status: 400 });
    }

    const bucketName = getBucketName();
    if (!bucketName) {
      return NextResponse.json({ error: 'Cloud storage bucket not configured' }, { status: 500 });
    }

    const exists = await cloudStorage.exists(path);
    if (!exists) {
      return NextResponse.json({ error: 'File not found' }, { status: 404 });
    }

    const url = await cloudStorage.getSignedDownloadUrl(path, { expiresIn: 600 });
    return NextResponse.redirect(url);
  } catch (e) {
    return NextResponse.json({ error: e?.message || 'Failed to create download link' }, { status: 500 });
  }
}
