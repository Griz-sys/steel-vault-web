// S3 Sign endpoint - identical to gcs/sign but for S3
// Imports the same cloudStorage abstraction which now uses S3
import { POST as GCS_POST } from '../../gcs/sign/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const POST = GCS_POST;
