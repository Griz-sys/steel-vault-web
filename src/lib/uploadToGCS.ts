// BACKWARD COMPATIBILITY WRAPPER
// This file provides backward compatibility for code that imports from uploadToGCS
// All functionality has been migrated to AWS S3 (uploadToS3.ts)

export {
  uploadToS3Direct as uploadToGCSDirect,
  uploadToS3BackgroundJob as uploadToGCSBackgroundJob,
  pollJobStatus
} from './uploadToS3';
