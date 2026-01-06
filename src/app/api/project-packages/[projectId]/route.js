import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// GET list of packages for a given projectId (shape matches admin UI expectations)
export async function GET(req, { params }) {
  try {
    const resolvedParams = await params;
    const projectIdRaw = resolvedParams?.projectId;
    const numId = Number(projectIdRaw);
    if (!Number.isFinite(numId) || numId <= 0) {
      return NextResponse.json([], { status: 200 });
    }
    const items = await prisma.projectPackage.findMany({
      where: { projectid: BigInt(numId) },
      orderBy: { createdat: 'desc' },
      select: {
        id: true,
        name: true,
        packagenumber: true,
        tentativedate: true,
        status: true,
      },
    });

    // Map BigInt and Date fields to JSON-safe primitives and expected keys
    const data = (items || []).map((p) => ({
      id: Number(p.id),
      name: p.name || (p.packagenumber ? String(p.packagenumber) : 'Package'),
      packagenumber: p.packagenumber || null,
      tentativedate: p.tentativedate ? new Date(p.tentativedate).toISOString().slice(0, 10) : null,
      status: p.status || null,
    }));

    return NextResponse.json(data);
  } catch (e) {
    console.error('GET /api/project-packages/[projectId] error:', e?.message || e);
    return NextResponse.json([], { status: 200 });
  }
}
