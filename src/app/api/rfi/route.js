import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma.js";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function serialize(value) {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(serialize);
  if (value && typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value)) out[k] = serialize(value[k]);
    return out;
  }
  return value;
}

// GET /api/rfi?projectId=...  — list RFIs for a project (or all for the user's scope)
export async function GET(req) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get("projectId");

    const where = {};
    if (projectId) {
      where.projectid = BigInt(projectId);
    }

    // Client PM sees only RFIs for their projects
    const userType = String(session.user.userType || "").toLowerCase();
    if (userType === "client") {
      // Find all projects where this user is clientPm
      const userId = session.user.id ? Number(session.user.id) : null;
      if (userId) {
        const clientProjects = await prisma.project.findMany({
          where: { clientPMs: { some: { userId } } },
          select: { id: true },
        });
        const projectIds = clientProjects.map((p) => p.id);
        if (!projectId) {
          where.projectid = { in: projectIds };
        }
      }
    }

    const rfis = await prisma.projectRFI.findMany({
      where,
      orderBy: { createdat: "desc" },
    });

    return NextResponse.json(serialize(rfis));
  } catch (e) {
    console.error("RFI GET error:", e);
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

// POST /api/rfi  — create a new RFI (employee)
export async function POST(req) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const { projectId, rfinumber, remark, status, attachments } = body;

    if (!projectId || !rfinumber || !remark) {
      return NextResponse.json(
        { error: "projectId, rfinumber and remark are required" },
        { status: 400 }
      );
    }

    const rfi = await prisma.projectRFI.create({
      data: {
        projectid: BigInt(projectId),
        rfinumber: String(rfinumber),
        remark: String(remark),
        status: status || "ASKED",
        date: new Date(),
        attachments: attachments || [],
      },
    });

    // Notify all assigned Client PMs via email
    try {
      const project = await prisma.project.findUnique({
        where: { id: BigInt(projectId) },
        include: {
          client: true,
          clientPMs: { include: { user: { select: { email: true, name: true } } } },
        },
      });

      let clientPmUsers = (project?.clientPMs || [])
        .map((link) => link.user)
        .filter((u) => u?.email);

      // Legacy fallback for projects that predate the join table (shouldn't
      // happen post-migration, but kept for safety)
      if (!clientPmUsers.length && project?.clientPm) {
        const legacyUser = await prisma.user.findUnique({
          where: { id: project.clientPm },
          select: { email: true, name: true },
        });
        if (legacyUser?.email) clientPmUsers = [legacyUser];
      }

      if (clientPmUsers.length) {
        const origin =
          process.env.NEXT_PUBLIC_BASE_URL ||
          process.env.NEXT_PUBLIC_SITE_URL ||
          "http://localhost:3000";

        await fetch(`${origin}/api/send-email`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "origin": origin,
            "cookie": req.headers.get("cookie") || "",
          },
          body: JSON.stringify({
            to: clientPmUsers.map((u) => u.email).join("; "),
            subject: `New RFI #${rfinumber} - ${project.name}`,
            html: `
<p>Dear ${clientPmUsers.map((u) => u.name).filter(Boolean).join(", ") || "Client"},</p>
<p>A new Request for Information (RFI) has been raised for project <strong>${project.name}</strong>.</p>
<table style="border-collapse:collapse;width:100%;font-size:14px;">
  <tr><td style="padding:6px;font-weight:bold;width:140px;">RFI Number:</td><td style="padding:6px;">${rfinumber}</td></tr>
  <tr><td style="padding:6px;font-weight:bold;">Status:</td><td style="padding:6px;">ASKED</td></tr>
  <tr><td style="padding:6px;font-weight:bold;">Remark:</td><td style="padding:6px;">${remark}</td></tr>
</table>
<p>Please log in to Steel Vault to respond to this RFI.</p>
            `,
            projectName: project.name,
          }),
        });
      }
    } catch (emailErr) {
      console.warn("RFI email notification failed:", emailErr.message);
    }

    return NextResponse.json(serialize(rfi), { status: 201 });
  } catch (e) {
    console.error("RFI POST error:", e);
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
