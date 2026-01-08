// BACKWARD COMPATIBILITY WRAPPER
// This file provides backward compatibility for code that imports from gcs.js
// All functionality has been migrated to AWS S3

export { getS3Client as getGCSStorage } from './cloudStorage.js';