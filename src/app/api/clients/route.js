import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma.js";
import { getS3Client } from "@/lib/cloudStorage";
import { getBucketName } from "@/lib/cloudStorage";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { guardRequest } from "@/lib/apiGuard";

export const runtime = 'nodejs';
const S3_BUCKET = getBucketName();

export async function GET(req) {
  const { blocked } = await guardRequest(req);
  if (blocked) return blocked;

  try {
    // Introspect columns to handle varying schema
    const cols = await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Client'`;
    const colSet = new Set((cols || []).map((r) => r.column_name || r.column_Name || r.COLUMN_NAME));
    
    const pick = (...names) => names.find((n) => n && colSet.has(n)) || null;
    const q = (c) => `"${c}"`;
    
    // Build SELECT list dynamically
    const selectParts = [
      `${q('id')} AS "id"`,
      `${q('name')} AS "name"`,
      pick('email') ? `${q('email')} AS "email"` : `NULL AS "email"`,
      pick('contactNo', 'contactno') ? `${q(pick('contactNo', 'contactno'))} AS "contactNo"` : `NULL AS "contactNo"`,
      pick('address') ? `${q('address')} AS "address"` : `NULL AS "address"`,
      pick('DB_URL', 'dbUrl', 'dburl') ? `${q(pick('DB_URL', 'dbUrl', 'dburl'))} AS "dbUrl"` : `NULL AS "dbUrl"`,
      pick('createdAt', 'createdat') ? `${q(pick('createdAt', 'createdat'))} AS "createdAt"` : `NULL AS "createdAt"`,
      pick('updatedAt', 'updatedat') ? `${q(pick('updatedAt', 'updatedat'))} AS "updatedAt"` : `NULL AS "updatedAt"`,
      pick('configuration') ? `${q('configuration')} AS "configuration"` : `'{}'::jsonb AS "configuration"`,
      pick('ccListData', 'cclistdata') ? `${q(pick('ccListData', 'cclistdata'))} AS "ccListData"` : `'[]'::jsonb AS "ccListData"`,
      pick('folderStructure', 'folderstructure') ? `${q(pick('folderStructure', 'folderstructure'))} AS "folderStructure"` : `'{}'::jsonb AS "folderStructure"`,
      pick('companyName', 'companyname') ? `${q(pick('companyName', 'companyname'))} AS "companyName"` : `NULL AS "companyName"`,
      pick('notes') ? `${q('notes')} AS "notes"` : `NULL AS "notes"`,
    ];
    
    const sql = `SELECT ${selectParts.join(', ')} FROM "Client" ORDER BY ${q('id')} ASC`;
    const clients = await prisma.$queryRawUnsafe(sql);
    
    if (!clients || clients.length === 0) return NextResponse.json([]);

    const clientIds = clients.map(c => Number(c.id)).filter(id => Number.isFinite(id));
    
    // Check Project table columns
    const projCols = await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Project'`;
    const projColSet = new Set((projCols || []).map((r) => r.column_name || r.column_Name || r.COLUMN_NAME));
    const projPick = (...names) => names.find((n) => n && projColSet.has(n)) || null;
    const projQ = (c) => `"${c}"`;
    
    const clientIdCol = projPick('clientId', 'clientid');
    const statusCol = projPick('status');
    
    let grouped = [];
    if (clientIdCol && clientIds.length > 0) {
      // Build placeholders for IN clause
      const placeholders = clientIds.map((_, i) => `$${i + 1}`).join(', ');
      if (statusCol) {
        // Use raw SQL for groupBy to handle schema variations
        const groupSql = `
          SELECT ${projQ(clientIdCol)} AS "clientId", 
                 ${projQ(statusCol)} AS "status", 
                 COUNT(*)::int AS "count"
          FROM "Project"
          WHERE ${projQ(clientIdCol)} IN (${placeholders})
          GROUP BY ${projQ(clientIdCol)}, ${projQ(statusCol)}
        `;
        grouped = await prisma.$queryRawUnsafe(groupSql, ...clientIds);
      } else {
        // No status column, just count by client
        const groupSql = `
          SELECT ${projQ(clientIdCol)} AS "clientId", 
                 'UNKNOWN' AS "status", 
                 COUNT(*)::int AS "count"
          FROM "Project"
          WHERE ${projQ(clientIdCol)} IN (${placeholders})
          GROUP BY ${projQ(clientIdCol)}
        `;
        grouped = await prisma.$queryRawUnsafe(groupSql, ...clientIds);
      }
    }

    // Aggregate counts
    const ACTIVE_STATUSES = new Set(['Live', 'PLANNING', 'IN_PROGRESS']); // treat legacy 'Live' & new statuses as active
    const COMPLETED_STATUSES = new Set(['COMPLETED']);

    const statsMap = new Map();
    for (const row of grouped) {
      const key = Number(row.clientId);
      const status = (row.status || 'UNKNOWN').toString();
      const count = Number(row.count || 0);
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
  const { blocked } = await guardRequest(req, { roles: ["admin"] });
  if (blocked) return blocked;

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
      console.warn("Storage bucket not set (SPACES_BUCKET or AWS_S3_BUCKET); skipping folder creation.");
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
