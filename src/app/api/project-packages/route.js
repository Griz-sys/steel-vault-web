import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Mirror of /api/packages POST to support existing UI calls
export async function POST(req) {
  try {
    const body = await req.json();
    const rawProjectId = body?.projectid ?? body?.projectId;
    const name = String(body?.name || '').trim();
    if (!rawProjectId || !name) {
      return NextResponse.json({ error: 'projectid and name required' }, { status: 400 });
    }

    // Safely coerce to BigInt (ProjectPackage.projectid is BigInt)
    const numId = Number(rawProjectId);
    if (!Number.isFinite(numId) || numId <= 0) {
      return NextResponse.json({ error: 'invalid projectid' }, { status: 400 });
    }

    const data = {
      projectid: BigInt(numId),
      name,
      packagenumber: body?.packagenumber || null,
      tentativedate: body?.tentativedate ? new Date(body.tentativedate) : null,
      status: body?.status || null,
      notes: body?.notes || null,
    };

    const created = await prisma.projectPackage.create({ data });
    return NextResponse.json({ id: Number(created.id) });
  } catch (e) {
    console.error('POST /api/project-packages error:', e?.message || e);
    return NextResponse.json({ error: e?.message || 'Failed to create package' }, { status: 500 });
  }
}
