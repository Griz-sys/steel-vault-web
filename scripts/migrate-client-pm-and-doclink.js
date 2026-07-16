import { prisma } from '../src/lib/prisma.js';

/**
 * Migration script for two additive, nullable schema changes:
 *   1. ProjectClientPM join table - lets a project have multiple Client PMs
 *      (backfilled from the existing single Project.clientPm column)
 *   2. ProjectDrawing.documentLogId - links a published file to the exact
 *      transmittal ZIP it was sent in
 *
 * Both changes are purely additive (new table / new nullable column) and do
 * not modify or drop any existing data. Safe to run multiple times.
 *
 * Run this on the production database BEFORE deploying the new app code.
 *
 * Usage: node scripts/migrate-client-pm-and-doclink.js
 */
async function main() {
  try {
    console.log('Starting Client PM + Document Log link migration...');

    // ---------- 1. ProjectClientPM table ----------
    const tableCheck = await prisma.$queryRaw`
      SELECT EXISTS (
        SELECT FROM information_schema.tables
        WHERE table_schema = 'public'
        AND table_name = 'ProjectClientPM'
      );
    `;

    if (tableCheck[0]?.exists) {
      console.log('✓ ProjectClientPM table already exists, skipping creation');
    } else {
      console.log('Creating ProjectClientPM table...');

      await prisma.$executeRawUnsafe(`
        CREATE TABLE "ProjectClientPM" (
          "id" SERIAL PRIMARY KEY,
          "projectId" BIGINT NOT NULL,
          "userId" INTEGER NOT NULL,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
      `);

      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "ProjectClientPM_projectId_idx" ON "ProjectClientPM"("projectId");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "ProjectClientPM_userId_idx" ON "ProjectClientPM"("userId");
      `);
      await prisma.$executeRawUnsafe(`
        CREATE UNIQUE INDEX IF NOT EXISTS "ProjectClientPM_projectId_userId_key" ON "ProjectClientPM"("projectId", "userId");
      `);

      await prisma.$executeRawUnsafe(`
        ALTER TABLE "ProjectClientPM"
          ADD CONSTRAINT "ProjectClientPM_projectId_fkey"
          FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
      `);
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "ProjectClientPM"
          ADD CONSTRAINT "ProjectClientPM_userId_fkey"
          FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
      `);

      console.log('✓ ProjectClientPM table, indexes, and foreign keys created');
    }

    // Backfill: carry every project's existing single Client PM assignment
    // into the join table. ON CONFLICT DO NOTHING makes this safe to re-run
    // and a no-op for projects already backfilled or already migrated.
    const backfillResult = await prisma.$executeRawUnsafe(`
      INSERT INTO "ProjectClientPM" ("projectId", "userId")
      SELECT p."id", p."clientPm"
      FROM "Project" p
      WHERE p."clientPm" IS NOT NULL
      ON CONFLICT ("projectId", "userId") DO NOTHING;
    `);
    console.log(`✓ Backfilled existing single Client PM assignments (${backfillResult} row(s) inserted)`);

    // ---------- 2. ProjectDrawing.documentLogId ----------
    const columnCheck = await prisma.$queryRaw`
      SELECT EXISTS (
        SELECT FROM information_schema.columns
        WHERE table_schema = 'public'
        AND table_name = 'ProjectDrawing'
        AND column_name = 'documentLogId'
      );
    `;

    if (columnCheck[0]?.exists) {
      console.log('✓ ProjectDrawing.documentLogId already exists, skipping');
    } else {
      console.log('Adding ProjectDrawing.documentLogId column...');

      await prisma.$executeRawUnsafe(`
        ALTER TABLE "ProjectDrawing" ADD COLUMN "documentLogId" INTEGER;
      `);
      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "ProjectDrawing_documentLogId_idx" ON "ProjectDrawing"("documentLogId");
      `);
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "ProjectDrawing"
          ADD CONSTRAINT "ProjectDrawing_documentLogId_fkey"
          FOREIGN KEY ("documentLogId") REFERENCES "DocumentLog"("id") ON DELETE SET NULL ON UPDATE CASCADE;
      `);

      console.log('✓ ProjectDrawing.documentLogId column, index, and foreign key created');
    }

    console.log('\n✅ Migration completed successfully! No existing data was modified or removed.');
  } catch (error) {
    console.error('❌ Error during migration:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
