import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma.js";

export const runtime = 'nodejs';

function serializeBigInt(data) {
  return JSON.parse(
    JSON.stringify(data, (_, v) => (typeof v === "bigint" ? v.toString() : v))
  );
}

export async function GET(req, context) {
  try {
    const params = await context.params;
    const id = BigInt(params.id);
    const project = await prisma.project.findUnique({
      where: { id },
      include: {
        client: { select: { id: true, name: true } },
        solTL: { select: { id: true, name: true, userType: true } },
      },
    });
    if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json(serializeBigInt(project));
  } catch (err) {
    console.error("❌ Projects GET by id error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PATCH(req, context) {
  try {
    const params = await context.params;
    const id = BigInt(params.id);
    const data = await req.json();
    // Allow only known updatable fields
    // NOTE: solProjectNo is now explicitly allowed so SOL Project No can be edited
    const allowed = [
      'name','description','clientId','solTLId','clientPm','estimationDate','startDate','endDate','expectedCompletion','totalProjectHours','actualProjectHours','totalSheetQty','weightTonnage','projectComplexity','solJobNo','solProjectNo','projectType','projectSubType','branch','priority','status','progress','totalDays','projectDataFolder','estimationRows'
    ];
    const clean = {};
    for (const k of allowed) {
      if (data[k] !== undefined) clean[k] = data[k];
    }
    // Coerce ids (treat empty string as null)
    if (clean.clientId !== undefined) clean.clientId = clean.clientId === '' || clean.clientId === null ? null : Number(clean.clientId);
    if (clean.solTLId !== undefined) clean.solTLId = clean.solTLId === '' || clean.solTLId === null ? null : Number(clean.solTLId);
    if (clean.clientPm !== undefined) clean.clientPm = clean.clientPm === '' || clean.clientPm === null ? null : Number(clean.clientPm);

    // Parse dates: convert non-empty values to Date, empty -> remove key, invalid -> 400
    for (const dkey of ['estimationDate','startDate','endDate','expectedCompletion']) {
      if (clean[dkey] === '' || clean[dkey] === null || clean[dkey] === undefined) {
        // remove key so Prisma doesn't attempt to write invalid type
        delete clean[dkey];
        continue;
      }
      const dt = new Date(clean[dkey]);
      if (Number.isNaN(dt.getTime())) {
        return NextResponse.json({ error: `Invalid date for ${dkey}` }, { status: 400 });
      }
      clean[dkey] = dt;
    }

    // Parse progress/totalDays: if empty or undefined, omit; if not numeric, return 400
    if (clean.progress === '' || clean.progress === null || clean.progress === undefined) {
      delete clean.progress;
    } else {
      const p = Number(clean.progress);
      if (Number.isNaN(p)) return NextResponse.json({ error: 'Invalid numeric value for progress' }, { status: 400 });
      clean.progress = p;
    }
    if (clean.totalDays === '' || clean.totalDays === null || clean.totalDays === undefined) {
      delete clean.totalDays;
    } else {
      const td = Number(clean.totalDays);
      if (Number.isNaN(td)) return NextResponse.json({ error: 'Invalid numeric value for totalDays' }, { status: 400 });
      clean.totalDays = td;
    }

    // Normalize and enforce unique solProjectNo on update (if provided)
    if (Object.prototype.hasOwnProperty.call(clean, 'solProjectNo')) {
      const raw = clean.solProjectNo;
      if (raw === '' || raw === null || raw === undefined) {
        // Do not allow clearing to empty string; just drop the update
        delete clean.solProjectNo;
      } else {
        const solProjectNo = String(raw).trim();
        if (!solProjectNo) {
          delete clean.solProjectNo;
        } else {
          // Check for conflicts with other projects before hitting the unique constraint
          const existing = await prisma.project.findFirst({
            where: {
              solProjectNo,
              NOT: { id },
            },
          });
          if (existing) {
            return NextResponse.json(
              { error: 'SOL Project No already exists' },
              { status: 409 }
            );
          }
          clean.solProjectNo = solProjectNo;
        }
      }
    }

    const updated = await prisma.project.update({ where: { id }, data: clean });
    return NextResponse.json(serializeBigInt(updated));
  } catch (err) {
    console.error("❌ Projects PATCH error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(req, context) {
  try {
    const params = await context.params;
    console.log('DELETE project params:', params);
    const id = BigInt(params.id);
    console.log('DELETE project BigInt id:', id);

    // Check if project exists first
    const exists = await prisma.project.findUnique({ where: { id } });
    console.log('Project exists?', exists ? 'YES' : 'NO');
    
    if (!exists) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    // Cascade delete dependents and project in a single transaction
    const result = await prisma.$transaction([
      prisma.documentLog.deleteMany({ where: { projectId: id } }),
      prisma.projectDrawing.deleteMany({ where: { projectId: id } }),
      prisma.upload.deleteMany({ where: { projectId: id } }),
      prisma.projectPackage.deleteMany({ where: { projectid: id } }),
      prisma.projectRFI.deleteMany({ where: { projectid: id } }),
      prisma.project.delete({ where: { id } }),
    ]);
    
    console.log('DELETE project success');
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("❌ Projects DELETE error:", err);
    console.error("Error code:", err.code);
    console.error("Error message:", err.message);
    // Return 409 for FK violations, 404 if not found
    const status = String(err.code) === 'P2003' ? 409 : String(err.code) === 'P2025' ? 404 : 500;
    return NextResponse.json({ error: err.message }, { status });
  }
}
