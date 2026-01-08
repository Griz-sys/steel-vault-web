// S3 Sign endpoint - identical to gcs/sign but for S3
// Imports the same cloudStorage abstraction which now uses S3
export { POST, runtime, dynamic } from '../gcs/sign/route';
