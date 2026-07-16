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

// GET /api/rfi/[id]  — fetch a single RFI
export async function GET(req, { params }) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rfi = await prisma.projectRFI.findUnique({
      where: { id: BigInt(params.id) },
    });

    if (!rfi) {
      return NextResponse.json({ error: "RFI not found" }, { status: 404 });
    }

    return NextResponse.json(serialize(rfi));
  } catch (e) {
    console.error("RFI GET [id] error:", e);
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

// PATCH /api/rfi/[id]  — respond to an RFI (client PM), or update status
export async function PATCH(req, { params }) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const { answer, responseAttachments, status } = body;

    const existing = await prisma.projectRFI.findUnique({
      where: { id: BigInt(params.id) },
    });
    if (!existing) {
      return NextResponse.json({ error: "RFI not found" }, { status: 404 });
    }

    // Merge response attachments into existing attachments JSON
    let currentAttachments = Array.isArray(existing.attachments)
      ? existing.attachments
      : [];
    if (Array.isArray(responseAttachments) && responseAttachments.length > 0) {
      currentAttachments = [...currentAttachments, ...responseAttachments];
    }

    const updated = await prisma.projectRFI.update({
      where: { id: BigInt(params.id) },
      data: {
        answer: answer !== undefined ? String(answer) : existing.answer,
        status: status || "RESPONDED",
        answereddate: new Date(),
        attachments: currentAttachments,
      },
    });

    // Notify the TL/employee via email
    try {
      const project = await prisma.project.findUnique({
        where: { id: existing.projectid },
        include: { solTL: true },
      });

      if (project?.solTL?.email) {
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
            to: project.solTL.email,
            subject: `RFI #${existing.rfinumber} Responded - ${project.name}`,
            html: `
<p>Dear ${project.solTL.name || "Team"},</p>
<p>The client has responded to RFI <strong>#${existing.rfinumber}</strong> for project <strong>${project.name}</strong>.</p>
<table style="border-collapse:collapse;width:100%;font-size:14px;">
  <tr><td style="padding:6px;font-weight:bold;width:140px;">RFI Number:</td><td style="padding:6px;">${existing.rfinumber}</td></tr>
  <tr><td style="padding:6px;font-weight:bold;">Your Remark:</td><td style="padding:6px;">${existing.remark || ""}</td></tr>
  <tr><td style="padding:6px;font-weight:bold;">Client Answer:</td><td style="padding:6px;">${answer || ""}</td></tr>
  <tr><td style="padding:6px;font-weight:bold;">Status:</td><td style="padding:6px;">RESPONDED</td></tr>
</table>
<p>Please log in to Steel Vault to view the full response.</p>
            `,
            projectName: project.name,
          }),
        });
      }
    } catch (emailErr) {
      console.warn("RFI response email failed:", emailErr.message);
    }

    return NextResponse.json(serialize(updated));
  } catch (e) {
    console.error("RFI PATCH error:", e);
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
