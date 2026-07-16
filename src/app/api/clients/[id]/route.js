import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma.js";
import { guardRequest } from "@/lib/apiGuard";

export const runtime = 'nodejs';

export async function PATCH(req, context) {
  const { blocked } = await guardRequest(req, { roles: ["admin"] });
  if (blocked) return blocked;

  try {
    const { params } = await context;
    const id = Number(params.id);
    const data = await req.json();
    const updated = await prisma.client.update({ where: { id }, data });
    return NextResponse.json(updated);
  } catch (err) {
    console.error("❌ Clients PATCH error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(req, context) {
  const { blocked } = await guardRequest(req, { roles: ["admin"] });
  if (blocked) return blocked;

  try {
    const { params } = await context;
    const id = Number(params.id);
    
    // Check if client exists
    const exists = await prisma.client.findUnique({ where: { id } });
    if (!exists) {
      return NextResponse.json({ error: 'Client not found' }, { status: 404 });
    }
    
    const deleted = await prisma.client.delete({ where: { id } });
    return NextResponse.json(deleted);
  } catch (err) {
    console.error("❌ Clients DELETE error:", err);
    const status = String(err.code) === 'P2025' ? 404 : String(err.code) === 'P2003' ? 409 : 500;
    return NextResponse.json({ error: err.message }, { status });
  }
}
