import { prisma } from '../src/lib/prisma.js';

/**
 * Migration script to create the Job table in production
 * Run this on the production database before deploying the code changes
 * 
 * Usage: node scripts/migrate-job-table.js
 */
async function main() {
  try {
    console.log('Starting Job table migration...');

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

    // Create indexes for better query performance
    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "Job_status_idx" ON "Job"("status");
    `);

    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "Job_createdAt_idx" ON "Job"("createdAt");
    `);

    // Create function to update updatedAt timestamp
    await prisma.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION update_updated_at_column()
      RETURNS TRIGGER AS $$
      BEGIN
        NEW."updatedAt" = CURRENT_TIMESTAMP;
        RETURN NEW;
      END;
      $$ language 'plpgsql';
    `);

    // Create trigger for auto-updating updatedAt
    await prisma.$executeRawUnsafe(`
      DROP TRIGGER IF EXISTS update_job_updated_at ON "Job";
    `);

    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER update_job_updated_at
      BEFORE UPDATE ON "Job"
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();
    `);

    console.log('✓ Job table created successfully');
    console.log('✓ Indexes created');
    console.log('✓ UpdatedAt trigger created');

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

    console.log('\n✅ Migration completed successfully!');

  } catch (error) {
    console.error('❌ Error during migration:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
