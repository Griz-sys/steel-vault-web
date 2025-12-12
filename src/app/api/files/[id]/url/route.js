import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma.js";
import { cloudStorage } from "@/lib/cloudStorageService";
import { getBucketName } from "@/lib/cloudStorage";

const BUCKET_NAME = getBucketName();
const SIGNED_URL_EXP_MIN = Number(process.env.SIGNED_URL_EXP_MIN || 15);

export async function GET(req, { params }) {
  try {
    const { id } = await params;
    if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

    const doc = await prisma.documentLog.findUnique({ where: { id: Number(id) } });
    if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const objectPath = doc.storagePath; // we store objectPath like 'clients/1-.../file.pdf'
    if (!objectPath) return NextResponse.json({ error: "No object path for this file" }, { status: 400 });

    // Basic safety check
    if (objectPath.includes("..") || !objectPath.startsWith("clients/")) {
      return NextResponse.json({ error: "Invalid object path" }, { status: 400 });
    }

    const expiresAt = Date.now() + SIGNED_URL_EXP_MIN * 60 * 1000;
    const url = await cloudStorage.getSignedDownloadUrl(objectPath, {
      expiresIn: SIGNED_URL_EXP_MIN * 60 // convert minutes to seconds
    });

    return NextResponse.json({ url, expiresAt: new Date(expiresAt).toISOString() });
  } catch (err) {
    console.error("Failed to create signed url:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
