import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma.js';
import { guardRequest } from '@/lib/apiGuard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Mirror of /api/packages POST to support existing UI calls
export async function POST(req) {
  const { blocked } = await guardRequest(req);
  if (blocked) return blocked;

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

// Delete a package by id (query `id` or body { id })
export async function DELETE(req) {
  try {
    const url = new URL(req.url);
    const idParam = url.searchParams.get('id');
    let id = idParam ? Number(idParam) : null;
    if (!id) {
      // try body
      try {
        const body = await req.json();
        id = body?.id ? Number(body.id) : null;
      } catch {}
    }
    if (!id || !Number.isFinite(id)) {
      return NextResponse.json({ error: 'id required' }, { status: 400 });
    }

    // Ensure no linked drawings exist to avoid accidental data loss
    const pkg = await prisma.projectPackage.findUnique({
      where: { id: BigInt(id) },
      include: { projectDrawings: { select: { id: true } } },
    });
    if (!pkg) return NextResponse.json({ error: 'package not found' }, { status: 404 });
    if (pkg.projectDrawings && pkg.projectDrawings.length > 0) {
      return NextResponse.json({ error: 'package has linked drawings; remove them first' }, { status: 400 });
    }

    await prisma.projectPackage.delete({ where: { id: BigInt(id) } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('DELETE /api/project-packages error:', e?.message || e);
    return NextResponse.json({ error: e?.message || 'Failed to delete package' }, { status: 500 });
  }
}
