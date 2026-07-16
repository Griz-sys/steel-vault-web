import { NextResponse } from 'next/server';
import { cloudStorage } from '@/lib/cloudStorageService';
import { getBucketName } from '@/lib/cloudStorage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Intentionally not session-gated: this endpoint is linked directly from
// email notifications (see /api/send-email) that recipients open outside
// an authenticated browser session. Protected instead by path entropy
// (client/project/timestamp/filename) rather than login.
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

    // Download the file content and serve it with a clean filename
    const fileBuffer = await cloudStorage.downloadToBuffer(path);
    
    // Extract original filename from path (remove timestamp prefix)
    // Files are stored as: .../uploads/1234567890-originalname.ext
    // We want to download as: originalname.ext
    const filename = path.split('/').pop() || 'download';
    const cleanFilename = filename.replace(/^\d+-/, ''); // Remove leading timestamp and dash
    
    // Determine MIME type
    const ext = cleanFilename.split('.').pop()?.toLowerCase();
    let mimeType = 'application/octet-stream';
    if (ext === 'pdf') mimeType = 'application/pdf';
    else if (ext === 'zip') mimeType = 'application/zip';
    else if (ext === 'xlsx') mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    else if (ext === 'xls') mimeType = 'application/vnd.ms-excel';
    else if (ext === 'jpg' || ext === 'jpeg') mimeType = 'image/jpeg';
    else if (ext === 'png') mimeType = 'image/png';
    else if (ext === 'txt') mimeType = 'text/plain';
    
    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        'Content-Type': mimeType,
        'Content-Length': fileBuffer.length,
        'Content-Disposition': `attachment; filename="${cleanFilename}"`,
        'Cache-Control': 'public, max-age=3600',
      },
    });
  } catch (e) {
    console.error('[download-link] error:', e);
    return NextResponse.json({ error: e?.message || 'Failed to download file' }, { status: 500 });
  }
}
