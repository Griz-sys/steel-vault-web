import { NextResponse } from "next/server";
import { cloudStorage } from "@/lib/cloudStorageService";
import { getBucketName } from "@/lib/cloudStorage";

const BUCKET_NAME = getBucketName();

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const path = searchParams.get("path");
    if (!path) {
      return NextResponse.json({ error: "Missing file path" }, { status: 400 });
    }
    if (!BUCKET_NAME) {
      return NextResponse.json({ error: "Cloud storage bucket not configured" }, { status: 500 });
    }
    
    const exists = await cloudStorage.exists(path);
    if (!exists) {
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }
    
    const url = await cloudStorage.getSignedDownloadUrl(path, {
      expiresIn: 600 // 10 minutes
    });
    return NextResponse.json({ url });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
