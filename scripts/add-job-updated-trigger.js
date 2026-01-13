import { prisma } from '../src/lib/prisma.js';

/**
 * Script to add updatedAt trigger for Job table
 */
async function main() {
  try {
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

    // Drop trigger if it exists
    await prisma.$executeRawUnsafe(`
      DROP TRIGGER IF EXISTS update_job_updated_at ON "Job";
    `);

    // Create trigger
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER update_job_updated_at
      BEFORE UPDATE ON "Job"
      FOR EACH ROW
      EXECUTE FUNCTION update_updated_at_column();
    `);

    console.log('✓ UpdatedAt trigger created for Job table');
  } catch (error) {
    console.error('Error creating trigger:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
