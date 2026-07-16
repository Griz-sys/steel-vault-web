import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma.js";
import { guardRequest } from "@/lib/apiGuard";

export const runtime = "nodejs";

// Stamps documentLogId onto the ProjectDrawing rows that were bundled into a
// just-uploaded transmittal ZIP, so the file <-> zip link is exact instead of
// an approximation. Called right after a transmittal ZIP finishes uploading.
export async function POST(req) {
  const { blocked } = await guardRequest(req);
  if (blocked) return blocked;

  try {
    const body = await req.json();
    const { projectId, packageId, documentLogId, entries } = body;

    const projectIdNum = Number(projectId);
    const documentLogIdNum = Number(documentLogId);
    if (!Number.isFinite(projectIdNum) || !Number.isFinite(documentLogIdNum)) {
      return NextResponse.json(
        { error: "projectId and documentLogId are required and must be numeric" },
        { status: 400 }
      );
    }

    const orConditions = (Array.isArray(entries) ? entries : [])
      .filter((e) => e && e.drgNo)
      .map((e) => ({
        drgNo: String(e.drgNo),
        revision: e.revision != null && e.revision !== "" ? String(e.revision) : null,
      }));

    if (!orConditions.length) {
      return NextResponse.json({ updated: 0 });
    }

    const where = {
      projectId: BigInt(projectIdNum),
      OR: orConditions,
    };
    if (packageId != null && packageId !== "") {
      const pkgNum = Number(packageId);
      if (Number.isFinite(pkgNum)) where.packageId = BigInt(pkgNum);
    }

    const result = await prisma.projectDrawing.updateMany({
      where,
      data: { documentLogId: documentLogIdNum },
    });

    return NextResponse.json({ updated: result.count });
  } catch (err) {
    console.error("❌ /api/project-drawings/link-zip error:", err);
    return NextResponse.json({ error: err.message || "Unexpected error" }, { status: 500 });
  }
}
