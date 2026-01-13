import { prisma } from '../src/lib/prisma.js';

/**
 * Script to add test packages to a project
 * Usage: node scripts/add-test-packages.js [projectName] [projectId]
 * Example: node scripts/add-test-packages.js Ouzinkie
 * Example: node scripts/add-test-packages.js "" 123
 */
async function main() {
  try {
    const projectName = process.argv[2] || 'Ouzinkie';
    const projectIdArg = process.argv[3];

    // First, introspect the actual column names
    const cols = await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Project'`;
    const colSet = new Set((cols || []).map((r) => r.column_name || r.column_Name || r.COLUMN_NAME));
    
    const projectNoCol = ['projectNo', 'ClientprojectNo', 'solProjectNo'].find(c => colSet.has(c)) || 'id';
    const nameCol = colSet.has('name') ? 'name' : 'id';

    let project;
    
    if (projectIdArg) {
      // Find by ID using raw SQL
      const id = BigInt(projectIdArg);
      const rows = await prisma.$queryRawUnsafe(
        `SELECT id, "${nameCol}" as name, "${projectNoCol}" as "projectNo" FROM "Project" WHERE id = $1`,
        id
      );
      if (!rows || rows.length === 0) {
        console.error(`Project with ID ${projectIdArg} not found`);
        process.exit(1);
      }
      project = rows[0];
    } else {
      // Find by name using raw SQL
      const rows = await prisma.$queryRawUnsafe(
        `SELECT id, "${nameCol}" as name, "${projectNoCol}" as "projectNo" FROM "Project" WHERE LOWER("${nameCol}") LIKE LOWER($1) LIMIT 1`,
        `%${projectName}%`
      );
      
      if (!rows || rows.length === 0) {
        console.error(`Project with name "${projectName}" not found`);
        console.log('\nAvailable projects:');
        const allProjects = await prisma.$queryRawUnsafe(
          `SELECT id, "${nameCol}" as name, "${projectNoCol}" as "projectNo" FROM "Project" ORDER BY id DESC LIMIT 10`
        );
        allProjects.forEach(p => {
          console.log(`  ID: ${p.id}, Name: ${p.name}, Project No: ${p.projectNo || 'N/A'}`);
        });
        process.exit(1);
      }
      project = rows[0];
    }

    console.log(`Found project: ${project.name} (ID: ${project.id}, Project No: ${project.projectNo || 'N/A'})`);

    // Sample packages to create
    const testPackages = [
      { name: 'Package 1', packagenumber: 'PKG-001', status: 'Active' },
      { name: 'Package 2', packagenumber: 'PKG-002', status: 'Active' },
      { name: 'Package 3', packagenumber: 'PKG-003', status: 'Pending' },
      { name: 'Foundation Package', packagenumber: 'FND-001', status: 'Active' },
      { name: 'Steel Package', packagenumber: 'STL-001', status: 'Active' },
    ];

    console.log(`\nCreating ${testPackages.length} test packages...`);

    for (const pkg of testPackages) {
      try {
        const created = await prisma.projectPackage.create({
          data: {
            projectid: project.id,
            name: pkg.name,
            packagenumber: pkg.packagenumber,
            status: pkg.status,
          },
        });
        console.log(`✓ Created: ${pkg.name} (ID: ${created.id})`);
      } catch (error) {
        // Check if package already exists
        if (error.code === 'P2002' || error.message?.includes('unique')) {
          console.log(`⚠ Package "${pkg.name}" already exists, skipping...`);
        } else {
          console.error(`✗ Failed to create "${pkg.name}":`, error.message);
        }
      }
    }

    // List all packages for this project using raw SQL
    const allPackagesRows = await prisma.$queryRawUnsafe(
      `SELECT id, name, packagenumber, status FROM "ProjectPackage" WHERE projectid = $1 ORDER BY createdat DESC`,
      project.id
    );
    const allPackages = allPackagesRows || [];

    console.log(`\n✓ Total packages for project "${project.name}": ${allPackages.length}`);
    console.log('\nPackages:');
    allPackages.forEach(pkg => {
      console.log(`  - ${pkg.name}${pkg.packagenumber ? ` (${pkg.packagenumber})` : ''}${pkg.status ? ` [${pkg.status}]` : ''}`);
    });

  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
