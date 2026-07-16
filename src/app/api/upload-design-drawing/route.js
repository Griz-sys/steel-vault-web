import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma.js";
import { cloudStorage } from "@/lib/cloudStorageService";
import { getBucketName } from "@/lib/cloudStorage";
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { guardRequest } from "@/lib/apiGuard";
import { validateUpload, sanitizeFilename } from "@/lib/uploadValidation";



export async function POST(req) {
  const { blocked, user } = await guardRequest(req);
  if (blocked) return blocked;

  try {
    const contentType = req.headers.get("content-type") || "";

    // If multipart/form-data -> enqueue upload job
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      const projectId = formData.get("projectId") || "unknown";

      const uploadError = validateUpload(file);
      if (uploadError) {
        return NextResponse.json({ error: uploadError }, { status: 400 });
      }

      // Derive the acting user from the verified session, not a client-supplied header.
      const userEmail = user.email;
      if (!userEmail) {
        return NextResponse.json({ error: "User email not provided" }, { status: 400 });
      }

      const user = await prisma.user.findUnique({ where: { email: userEmail } });
      if (!user || !user.clientId) {
        return NextResponse.json({ error: "User not associated with any company" }, { status: 403 });
      }

      const client = await prisma.client.findUnique({ where: { id: user.clientId } });
      if (!client) {
        return NextResponse.json({ error: "Client company not found" }, { status: 404 });
      }


      // --- Unified folder logic ---
      // Get client folder: clients/{clientId}-{clientName}
      let clientFolder = `clients/${client.id}`;
      let clientNameSafe = '';
      if (client.name) {
        clientNameSafe = String(client.name)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 80);
        clientFolder = `clients/${client.id}-${clientNameSafe}`;
      }

      // Get project folder: {projectId}-{projectName}
      let projectFolder = '';
      let projectNameSafe = '';
      try {
        const projectRecord = await prisma.project.findUnique({ where: { id: Number(projectId) } });
        if (projectRecord) {
          const raw = projectRecord.name || `project-${projectRecord.id}`;
          projectNameSafe = String(raw)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 80);
          projectFolder = `${projectRecord.id}-${projectNameSafe}`;
        }
      } catch (e) {
        console.warn('Could not resolve project name; using id fallback', e?.message || e);
      }

      const originalName = file.name || `upload-${Date.now()}`;
      const destName = `${Date.now()}_${sanitizeFilename(originalName)}`;
      // Add design-drawings subfolder for design drawing uploads
      const destinationPath = `${clientFolder}/${projectFolder}/design-drawings/${destName}`;

      // Get file size for logging
      const fileSize = file.size || 0;

      // Check if file/folder already exists (for logging navigation)
      let alreadyExists = false;
      try {
        alreadyExists = await cloudStorage.exists(destinationPath);
      } catch (e) {
        // ignore
      }

      // Convert Web ReadableStream to Node Readable and upload to cloud storage
      const nodeStream = Readable.fromWeb(file.stream());

      const abortHandler = () => {
        try { nodeStream.destroy?.(); } catch (e) {}
      };
      req.signal?.addEventListener?.('abort', abortHandler);

      try {
        await cloudStorage.uploadStream(destinationPath, nodeStream, {
          contentType: file.type || 'application/octet-stream',
          resumable: false
        });
      } finally {
        req.signal?.removeEventListener?.('abort', abortHandler);
      }

      // Do NOT make public. Persist the object path (private) in DB.
      const objectPath = destinationPath;

      try {
        const logType = alreadyExists ? 'NAVIGATE_EXISTING' : 'CLIENT_UPLOAD';
        const created = await prisma.documentLog.create({
          data: {
            fileName: file.name || `upload-${Date.now()}`,
            clientId: client.id,
            projectId: projectId ? Number(projectId) : null,
            storagePath: objectPath,
            size: fileSize,
            logType,
          },
        });
        // Notify the central API so it handles ProjectDrawing writes and
        // schema compatibility. Rely on the `/api/project-drawings` endpoint
        // instead of a direct Prisma upsert to keep a single authoritative
        // write path and avoid schema-drift/race conditions.
        try {
          const origin = req.headers.get('origin') || process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000';
          const drawingBaseRaw = String(file.name || '').replace(/\.[^/.]+$/, '').trim() || (file.name || `upload-${Date.now()}`);
          const drawingBase = (String(drawingBaseRaw).split('-')[0] || drawingBaseRaw).trim();
          await fetch(`${origin}/api/project-drawings`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'origin': origin,
              'cookie': req.headers.get('cookie') || '',
            },
            body: JSON.stringify({
              clientId: client.id,
              projectId: Number(projectId),
              packageId: undefined,
              entries: [{
                drgNo: drawingBase,
                category: 'A',
                revision: null,
                fileNames: [file.name],
                issueDate: new Date().toISOString().slice(0,10),
              }]
            })
          });
        } catch (fallbackErr) {
          console.warn('[upload-design-drawing] call to /api/project-drawings failed:', fallbackErr?.message || fallbackErr);
        }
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
        return NextResponse.json({
          message: alreadyExists ? 'File replaced/navigated' : 'Uploaded',
          record: typeof created !== 'undefined' ? serializeForJson(created) : { storagePath: objectPath },
        });
      } catch (logErr) {
        console.error('Failed to log document upload:', logErr.message || logErr);
      }
    }

    return NextResponse.json({ error: "Invalid content type" }, { status: 400 });
  } catch (err) {
    console.error("❌ API error in /api/upload-design-drawing POST:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
