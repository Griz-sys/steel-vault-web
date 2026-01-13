import { prisma } from '../src/lib/prisma.js';

/**
 * Script to check the status of recent jobs
 */
async function main() {
  try {
    const jobs = await prisma.$queryRawUnsafe(`
      SELECT id, type, status, attempts, error, "createdAt", "updatedAt"
      FROM "Job"
      ORDER BY "createdAt" DESC
      LIMIT 5
    `);

    console.log('\nRecent Jobs:');
    console.log('='.repeat(80));
    
    if (!jobs || jobs.length === 0) {
      console.log('No jobs found');
      return;
    }

    jobs.forEach(job => {
      console.log(`\nJob ID: ${job.id}`);
      console.log(`  Type: ${job.type}`);
      console.log(`  Status: ${job.status}`);
      console.log(`  Attempts: ${job.attempts}/${job.maxAttempts || 5}`);
      if (job.error) {
        console.log(`  Error: ${job.error}`);
      }
      console.log(`  Created: ${job.createdAt}`);
      console.log(`  Updated: ${job.updatedAt}`);
    });

    // Count jobs by status
    const statusCounts = await prisma.$queryRawUnsafe(`
      SELECT status, COUNT(*) as count
      FROM "Job"
      GROUP BY status
    `);

    console.log('\n\nJob Status Summary:');
    console.log('='.repeat(80));
    statusCounts.forEach(stat => {
      console.log(`  ${stat.status}: ${stat.count}`);
    });

  } catch (error) {
    console.error('Error checking jobs:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
