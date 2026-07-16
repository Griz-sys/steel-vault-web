import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma.js";
import { guardRequest } from "@/lib/apiGuard";

export const runtime = "nodejs";

export async function GET(req) {
  const { blocked } = await guardRequest(req);
  if (blocked) return blocked;

  try {
    const { searchParams } = new URL(req.url);
    const clientIdParam = searchParams.get("clientId");

    if (!clientIdParam) {
      return NextResponse.json(
        { error: "clientId is required" },
        { status: 400 }
      );
    }

    const clientId = Number(clientIdParam);
    if (!Number.isFinite(clientId) || clientId <= 0) {
      return NextResponse.json(
        { error: "clientId must be a positive number" },
        { status: 400 }
      );
    }

    const client = await prisma.client.findUnique({
      where: { id: clientId },
      select: { id: true, folderStructure: true },
    });

    if (!client) {
      return NextResponse.json(
        { error: "Client not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      clientId: client.id,
      folderStructure: client.folderStructure || {},
    });
  } catch (err) {
    console.error("❌ Error fetching client folderStructure:", err);
    return NextResponse.json(
      { error: "Failed to load client folderStructure" },
      { status: 500 }
    );
  }
}
