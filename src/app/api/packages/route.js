import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma.js';
import { guardRequest } from '@/lib/apiGuard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const projectId = Number(searchParams.get('projectId'));
    if (!projectId) return NextResponse.json([]);

    // Note: TL filtering is enforced at the frontend level in /dashboard/admin/projects
    // Projects are filtered by solTLId, so packages are only shown for assigned projects

    // Introspect columns to handle varying casing/names
    const cols = await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ProjectPackage'`;
    const colSet = new Set((cols || []).map((r) => r.column_name || r.column_Name || r.COLUMN_NAME));

    const pick = (...names) => names.find((n) => n && colSet.has(n)) || null;
    const q = (c) => `"${c}"`;

    // Common column variants
    const idCol = pick('id') || 'id';
    const nameCol = pick('name');
    const pkgNumCol = pick('packageNumber', 'packagenumber');
    const tentativeCol = pick('tentativeDate', 'tentativedate');
    const issueCol = pick('issueDate', 'issuedate');
    const statusCol = pick('status');
    const projectIdCol = pick('projectId', 'projectid');
    const createdAtCol = pick('createdAt', 'createdat', 'id');

    if (!projectIdCol) {
      // Table exists but no projectId column detected; return empty gracefully
      return NextResponse.json([]);
    }

    // Build SELECT list dynamically with safe aliases
    const selectParts = [
      `${q(idCol)} AS "id"`,
      nameCol ? `${q(nameCol)} AS "_name"` : `NULL AS "_name"`,
      pkgNumCol ? `${q(pkgNumCol)} AS "_packagenumber"` : `NULL AS "_packagenumber"`,
      tentativeCol ? `${q(tentativeCol)} AS "_tentative"` : `NULL AS "_tentative"`,
      issueCol ? `${q(issueCol)} AS "_issue"` : `NULL AS "_issue"`,
      statusCol ? `${q(statusCol)} AS "_status"` : `NULL AS "_status"`,
    ];

    const sql = `
      SELECT ${selectParts.join(', ')}
      FROM "public"."ProjectPackage"
      WHERE ${q(projectIdCol)} = $1
      ORDER BY ${q(createdAtCol)} DESC`;

    const rows = await prisma.$queryRawUnsafe(sql, projectId);

    const data = (rows || []).map((r) => ({
      id: Number(r.id),
      name: r._name || r._packagenumber || (r.id != null ? `Package-${r.id}` : 'Package'),
      packageNumber: r._packagenumber || null,
      tentativeDate: r._tentative || null,
      issueDate: r._issue || null,
      status: r._status || null,
    }));

    return NextResponse.json(data);
  } catch (e) {
    console.error('GET /api/packages error:', e?.message || e);
    return NextResponse.json([]); // fail soft to avoid breaking UI
  }
}

// Create a new package for a project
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
    console.error('POST /api/packages error:', e?.message || e);
    return NextResponse.json({ error: e?.message || 'Failed to create package' }, { status: 500 });
  }
}

// Delete a package by id (query param `id` or `packageId`).
export async function DELETE(req) {
  const { blocked } = await guardRequest(req);
  if (blocked) return blocked;

  try {
    const { searchParams } = new URL(req.url);
    const idParam = searchParams.get('id') || searchParams.get('packageId');
    const id = Number(idParam);
    if (!id || !Number.isFinite(id)) {
      return NextResponse.json({ error: 'id (package id) required' }, { status: 400 });
    }

    // Check for linked drawings to avoid accidental data loss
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
    console.error('DELETE /api/packages error:', e?.message || e);
    return NextResponse.json({ error: e?.message || 'Failed to delete package' }, { status: 500 });
  }
}
