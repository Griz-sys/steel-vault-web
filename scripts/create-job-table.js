import { prisma } from '../src/lib/prisma.js';

/**
 * Script to create the Job table if it doesn't exist
 */
async function main() {
  try {
    // Check if table exists
    const tableCheck = await prisma.$queryRaw`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'Job'
      );
    `;
    
    const exists = tableCheck[0]?.exists;
    
    if (exists) {
      console.log('✓ Job table already exists');
      return;
    }

    console.log('Creating Job table...');

    // Create the Job table
    await prisma.$executeRawUnsafe(`
      CREATE TABLE "Job" (
        id SERIAL PRIMARY KEY,
        type VARCHAR(255) NOT NULL,
        status VARCHAR(255) NOT NULL DEFAULT 'queued',
        payload JSONB NOT NULL,
        result JSONB,
        progress INTEGER DEFAULT 0,
        attempts INTEGER NOT NULL DEFAULT 0,
        "maxAttempts" INTEGER NOT NULL DEFAULT 5,
        error TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Create index on status for faster queries
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "Job_status_idx" ON "Job"("status");
    `);

    // Create index on createdAt for ordering
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "Job_createdAt_idx" ON "Job"("createdAt");
    `);

    console.log('✓ Job table created successfully');

    // Verify the table was created
    const verify = await prisma.$queryRaw`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_schema = 'public' 
      AND table_name = 'Job'
      ORDER BY ordinal_position;
    `;
    
    console.log('\nTable structure:');
    verify.forEach(col => {
      console.log(`  - ${col.column_name}: ${col.data_type}`);
    });

  } catch (error) {
    console.error('Error creating Job table:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
