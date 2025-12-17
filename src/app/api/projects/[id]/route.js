import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma.js";

export const runtime = 'nodejs';

function serializeBigInt(data) {
  return JSON.parse(
    JSON.stringify(data, (_, v) => (typeof v === "bigint" ? v.toString() : v))
  );
}

export async function PATCH(req, context) {
  try {
    const params = await context.params;
    const id = BigInt(params.id);
    const data = await req.json();
    // Allow only known updatable fields
    const allowed = [
      'name','description','clientId','solTLId','clientPm','estimationDate','startDate','endDate','expectedCompletion','totalProjectHours','actualProjectHours','totalSheetQty','weightTonnage','projectComplexity','solJobNo','projectType','projectSubType','branch','priority','status','progress','totalDays','projectDataFolder','estimationRows'
    ];
    const clean = {};
    for (const k of allowed) {
      if (data[k] !== undefined) clean[k] = data[k];
    }
    // Coerce ids (treat empty string as null)
    if (clean.clientId !== undefined) clean.clientId = clean.clientId === '' || clean.clientId === null ? null : Number(clean.clientId);
    if (clean.solTLId !== undefined) clean.solTLId = clean.solTLId === '' || clean.solTLId === null ? null : Number(clean.solTLId);
    if (clean.clientPm !== undefined) clean.clientPm = clean.clientPm === '' || clean.clientPm === null ? null : Number(clean.clientPm);

    // Parse dates: convert non-empty values to Date, empty -> null, invalid -> 400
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
    const id = BigInt(params.id);

    // Cascade delete dependents to satisfy FK constraints
    await prisma.$transaction([
      prisma.documentLog.deleteMany({ where: { projectId: id } }),
      prisma.projectDrawing.deleteMany({ where: { projectId: id } }),
      prisma.upload.deleteMany({ where: { projectId: id } }),
      prisma.projectPackage.deleteMany({ where: { projectid: id } }),
      prisma.projectRFI.deleteMany({ where: { projectid: id } }),
    ]);

    const deleted = await prisma.project.delete({ where: { id } });
    return NextResponse.json(serializeBigInt(deleted));
  } catch (err) {
    console.error("❌ Projects DELETE error:", err);
    // Return 409 for FK violations
    const status = String(err.code) === 'P2003' ? 409 : 500;
    return NextResponse.json({ error: err.message }, { status });
  }
}
