#!/usr/bin/env node
/**
 * CommonJS Worker Entry Point
 * 
 * INTENTIONAL DESIGN DECISION:
 * - This is a pure CommonJS file (.cjs) to avoid ESM + PM2 + native package conflicts
 * - The Next.js app remains ESM (package.json "type": "module")
 * - The worker is isolated as a Node.js CommonJS process
 * - This avoids issues with XLSX, native modules, and module resolution in PM2
 * 
 * To start the worker:
 *   node src/worker.cjs
 */

// Load environment variables
require("dotenv").config();

// Import Prisma client using CommonJS
const { prisma } = require("./lib/prisma.js");

// Import job handlers using CommonJS
// Note: parseExcelJob is converted to CJS; other jobs may follow if needed
const { handleParseExcel } = require("./lib/jobs/parseExcelJob.cjs");

const POLL_INTERVAL_MS = Number(process.env.JOB_POLL_INTERVAL_MS || 2000);

async function processOneJob() {
  // find one queued job and attempt to atomically claim it by setting status to 'running'
  const job = await prisma.job.findFirst({
    where: { status: "queued" },
    orderBy: { createdAt: "asc" },
  });
  if (!job) return null;

  // Try to atomically claim the job: only update if it's still queued
  const claimed = await prisma.job.updateMany({
    where: { id: job.id, status: "queued" },
    data: { status: "running", attempts: { increment: 1 } },
  });
  if (!claimed || claimed.count === 0) {
    // somebody else claimed or it was cancelled, skip
    return null;
  }

  // reload the job record after claim
  const claimedJob = await prisma.job.findUnique({ where: { id: job.id } });
  if (!claimedJob) return null;

  console.log("[WORKER] picked job", claimedJob.id, claimedJob.type);
  try {
    let result = null;
    
    // Handler dispatch - as we add CJS versions of other handlers, import and use them here
    if (claimedJob.type === "parse-excel") {
      result = await handleParseExcel(claimedJob, prisma);
    } else if (claimedJob.type === "publish-job") {
      // TODO: Convert handlePublishJob to CJS when needed
      throw new Error("publish-job handler not yet available in CJS worker");
    } else if (claimedJob.type === "validate-conflicts") {
      // TODO: Convert handleValidateConflicts to CJS when needed
      throw new Error("validate-conflicts handler not yet available in CJS worker");
    } else if (claimedJob.type === "generate-zip") {
      // TODO: Convert handleGenerateZip to CJS when needed
      throw new Error("generate-zip handler not yet available in CJS worker");
    } else if (claimedJob.type === "upload-file") {
      // TODO: Convert handleUploadJob to CJS when needed
      throw new Error("upload-file handler not yet available in CJS worker");
    } else {
      result = { message: "unknown job type" };
    }

    await prisma.job.update({
      where: { id: claimedJob.id },
      data: { status: "succeeded", result: result, progress: 100 },
    });
    console.log("[WORKER] job succeeded", claimedJob.id, claimedJob.type);
    return claimedJob.id;
  } catch (err) {
    console.error("[WORKER] job failed", claimedJob.id, err?.message || err);
    const attempts = (claimedJob.attempts || 0) + 1;
    const maxAttempts = claimedJob.maxAttempts || 5;
    const status = attempts >= maxAttempts ? "failed" : "queued";
    await prisma.job.update({
      where: { id: claimedJob.id },
      data: { status, error: err?.message || String(err), attempts },
    });
    return claimedJob.id;
  }
}

async function pollLoop() {
  while (true) {
    try {
      const res = await processOneJob();
      if (!res) {
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      }
    } catch (e) {
      console.error("[WORKER] poll error", e?.message || e);
      await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    }
  }
}

// Start worker if this file is run directly
if (require.main === module) {
  console.log("[WORKER] starting CommonJS worker poll loop...");
  console.log("[WORKER] polling interval:", POLL_INTERVAL_MS, "ms");
  pollLoop().catch((err) => {
    console.error("[WORKER] fatal error:", err);
    process.exit(1);
  });
}

module.exports = { pollLoop, processOneJob };
