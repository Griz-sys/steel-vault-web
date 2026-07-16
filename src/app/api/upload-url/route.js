import { NextResponse } from "next/server";
export const runtime = "nodejs";
import { prisma } from "@/lib/prisma.js";
import { cloudStorage } from "@/lib/cloudStorageService";
import { getBucketName } from "@/lib/cloudStorage";
import { guardRequest } from "@/lib/apiGuard";
import { getExtension, sanitizeFilename } from "@/lib/uploadValidation";

const BUCKET_NAME = getBucketName();

const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,80);

export async function POST(req) {
  const { blocked } = await guardRequest(req);
  if (blocked) return blocked;

  try {
    if (!BUCKET_NAME) {
      return NextResponse.json({ error: "Cloud storage bucket not configured" }, { status: 500 });
    }

    const { filename, contentType, clientId, projectId } = await req.json();

    if (!filename || !contentType) {
      return NextResponse.json({ error: "filename and contentType required" }, { status: 400 });
    }
    if (!getExtension(filename)) {
      return NextResponse.json({ error: "filename must include a file extension" }, { status: 400 });
    }

    // Build folders similar to your server route (lightweight; no heavy DB lookups)
    let clientFolder = clientId ? `clients/${clientId}` : "clients/unknown";
    try {
      if (clientId) {
        const client = await prisma.client.findUnique({ where: { id: Number(clientId) } });
        if (client?.name) clientFolder = `clients/${client.id}-${slugify(client.name)}`;
      }
    } catch {}

    let projFolder = "";
    try {
      if (projectId) {
        const proj = await prisma.project.findUnique({ where: { id: Number(projectId) } });
        if (proj) projFolder = `${proj.id}-${slugify(proj.name || `project-${proj.id}`)}`;
      }
    } catch {}

    const destName = `${Date.now()}_${sanitizeFilename(filename)}`;
    const destinationPath = `${clientFolder}/${projFolder}/${destName}`.replace(/\/+/g, "/");

    const { uploadUrl } = await cloudStorage.getSignedUploadUrl(destinationPath, {
      contentType,
      expiresIn: 600, // 10 min
    });

    return NextResponse.json({ uploadUrl, destinationPath });
  } catch (e) {
    console.error("upload-url error:", e);
    return NextResponse.json({ error: e.message || "failed to sign url" }, { status: 500 });
  }
}
