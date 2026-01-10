import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma.js";
import { getS3Client } from "@/lib/cloudStorage";
import { getBucketName } from "@/lib/cloudStorage";
import { PutObjectCommand } from "@aws-sdk/client-s3";

export const runtime = 'nodejs';
const S3_BUCKET = getBucketName();

export async function GET(req) {
  try {
    // Fetch clients selecting only columns that are guaranteed to exist in the current DB
    // This avoids failures when the live DB is missing newer optional columns (e.g., companyName)
    const clients = await prisma.client.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        contactNo: true,
        address: true,
        dbUrl: true, // mapped to DB_URL
        createdAt: true,
        updatedAt: true,
        // Include JSON configuration + folder structure so Edit dialogs can show existing setup
        configuration: true,
        ccListData: true,
        folderStructure: true,
        companyName: true,
        notes: true,
      }
    });
    if (clients.length === 0) return NextResponse.json([]);

    const clientIds = clients.map(c => c.id);
    // Group project counts by client & status
    const grouped = await prisma.project.groupBy({
      by: ['clientId', 'status'],
      where: { clientId: { in: clientIds } },
      _count: { _all: true }
    });

    // Aggregate counts
    const ACTIVE_STATUSES = new Set(['Live', 'PLANNING', 'IN_PROGRESS']); // treat legacy 'Live' & new statuses as active
    const COMPLETED_STATUSES = new Set(['COMPLETED']);

    const statsMap = new Map();
    for (const row of grouped) {
      const key = row.clientId;
      const status = row.status || 'UNKNOWN';
      const count = row._count._all;
      const bucket = statsMap.get(key) || { total: 0, active: 0, completed: 0 };
      bucket.total += count;
      if (ACTIVE_STATUSES.has(status)) bucket.active += count;
      if (COMPLETED_STATUSES.has(status)) bucket.completed += count;
      statsMap.set(key, bucket);
    }

    // Merge into response (do NOT persist every request to avoid churn)
    const enriched = clients.map(c => {
      const s = statsMap.get(c.id) || { total: 0, active: 0, completed: 0 };
      return {
        ...c,
        // Expose live computed stats alongside stored values for transparency
        computedTotalProjects: s.total,
        computedActiveProjects: s.active,
        computedCompletedProjects: s.completed,
      };
    });

    return NextResponse.json(enriched);
  } catch (err) {
    console.error("❌ API error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const body = await req.json();

    const client = await prisma.client.create({
      data: {
        name: body.name,
        email: body.email || "",
        companyName: body.companyName || "",
        contactNo: body.contactNo || "",
        address: body.address || "",
        configuration: body.configurationData || {},
        ccListData: body.ccListData || [],
        // Ensure folderStructure exists and is JSON
        folderStructure: body.folderStructure || {
          name: body.name || "client",
          children: [],
        },
      },
    });

    if (!S3_BUCKET) {
      console.warn("AWS_S3_BUCKET not set; skipping S3 folder creation.");
    } else {
      try {
        const s3 = getS3Client();
        // build a safe prefix
        const safeName = (client.name || "client").replace(/[^\w\-]+/g, "-").toLowerCase();
        const folderName = `clients/${client.id}-${safeName}-${Date.now()}`;
        const placeholderPath = `${folderName}/.keep`;

        // ensure bucket exists and we can access it with S3
        await s3.send(new PutObjectCommand({
          Bucket: S3_BUCKET,
          Key: placeholderPath,
          Body: "",
          ContentType: "application/x-empty"
        }));

        // Store relative path in dbUrl (no s3:// prefix for provider independence)
        const pathPrefix = `${folderName}/`;

        await prisma.client.update({
          where: { id: client.id },
          data: { dbUrl: pathPrefix },
        });

        const updated = await prisma.client.findUnique({ where: { id: client.id } });
        return NextResponse.json(updated);
      } catch (storageErr) {
        console.error("S3 error while creating folder:", storageErr);
        // return created client even if S3 failed (dbUrl will be empty)
        return NextResponse.json(client);
      }
    }

    return NextResponse.json(client);
  } catch (err) {
    console.error("❌ API error:", err);
    const status = String(err.code) === 'P2002' ? 409 : 500; // unique constraint violation
    const message = String(err.code) === 'P2002' ? 'Client with this email already exists' : err.message;
    return NextResponse.json({ error: message }, { status });
  }
}
