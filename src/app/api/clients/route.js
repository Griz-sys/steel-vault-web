import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma.js";
import { cloudStorage } from "@/lib/cloudStorageService";
import { getBucketName } from "@/lib/cloudStorage";

export const runtime = 'nodejs';
const BUCKET_NAME = getBucketName();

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
        // Note: omit companyName and other new fields to prevent column-not-found errors on older DBs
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
        folderStructure: body.folderStructure || {},
      },
    });

    if (!BUCKET_NAME) {
      console.warn("Cloud storage bucket not set; skipping folder creation.");
    } else {
      try {
        // build a safe prefix
        const safeName = (client.name || "client").replace(/[^\w\-]+/g, "-").toLowerCase();
        const folderName = `clients/${client.id}-${safeName}-${Date.now()}`;
        const placeholderPath = `${folderName}/.keep`;

        await cloudStorage.uploadBuffer(placeholderPath, Buffer.from("", "utf8"), {
          contentType: "application/x-empty"
        });

        // Persist the folder path in dbUrl for reference
        const folderPrefix = `${folderName}/`;

        await prisma.client.update({
          where: { id: client.id },
          data: { dbUrl: folderPrefix },
        });

        const updated = await prisma.client.findUnique({ where: { id: client.id } });
        return NextResponse.json(updated);
      } catch (cloudErr) {
        console.error("Cloud storage error while creating folder:", cloudErr);
        // return created client even if GCS failed (dbUrl will be empty)
        return NextResponse.json(client);
      }
    }

    return NextResponse.json(client);
  } catch (err) {
    console.error("❌ API error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
