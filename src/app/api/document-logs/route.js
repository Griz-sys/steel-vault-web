import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma.js';

export const runtime = 'nodejs';

export async function GET(req) {
  try {
    const url = new URL(req.url);
    const scope = url.searchParams.get('scope');
    const tlIdParam = url.searchParams.get('tlId');
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    }

    // Load minimal user info to determine access scope
    // Use findFirst to avoid Prisma `findUnique` errors when email is not a unique field
    const user = await prisma.user.findFirst({
      where: { email: session.user.email },
      select: { id: true, userType: true, clientId: true },
    });

    if (!user) {
      return NextResponse.json([], { status: 200 });
    }

    const userType = String(user.userType || '').toLowerCase();
    const isAdmin = userType === 'admin';
    const isClient = userType.includes('client');

    let where = {};
    if (scope === 'tl') {
      // Team-lead scoped: show only logs for projects where this user is solTL
      if (isAdmin) {
        // Admin can optionally scope by tlId
        const tlId = tlIdParam ? Number(tlIdParam) : null;
        if (Number.isFinite(tlId)) {
          where = { project: { solTLId: tlId } };
        } else {
          where = {};
        }
      } else {
        where = { project: { solTLId: user.id } };
      }
    } else {
      // Default behavior: admin sees all; employees and clients by clientId
      // But ADMIN_UPLOAD logs are visible to admin and employees regardless
      if (isAdmin) {
        where = {};
      } else if (isClient) {
        where = { clientId: user.clientId ?? undefined };
      } else {
        // Employee: show all logs including ADMIN_UPLOAD, regardless of clientId
        where = {};
      }
    }

    // For client users, hide admin uploads from the document log
    if (isClient && !isAdmin) {
      where = {
        ...where,
        logType: { not: 'ADMIN_UPLOAD' },
      };
    }

    const documentLogs = await prisma.documentLog.findMany({
      where,
      orderBy: { uploadedAt: 'desc' },
      include: {
        project: {
          select: {
            name: true,
            projectNo: true,
            solProjectNo: true,
          },
        },
        client: {
          select: {
            name: true,
            companyName: true,
          },
        },
      },
    });

    // Serialize BigInt and Date values for JSON responses
    function serializeForJson(value) {
      if (value instanceof Date) return value.toISOString();
      if (typeof value === 'bigint') return value.toString();
      if (Array.isArray(value)) return value.map(serializeForJson);
      if (value && typeof value === 'object') {
        const out = {};
        for (const k of Object.keys(value)) out[k] = serializeForJson(value[k]);
        return out;
      }
      return value;
    }

    return NextResponse.json(documentLogs.map(serializeForJson));
  } catch (err) {
    console.error('Failed to fetch document logs:', err);
    return NextResponse.json({ error: 'Failed to fetch document logs' }, { status: 500 });
  }
}
