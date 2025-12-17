import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma.js";

export const runtime = 'nodejs';

export async function PATCH(req, { params }) {
  try {
    const id = Number(params.id);
    const data = await req.json();
    const updated = await prisma.client.update({ where: { id }, data });
    return NextResponse.json(updated);
  } catch (err) {
    console.error("❌ Clients PATCH error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(req, { params }) {
  try {
    const id = Number(params.id);
    const deleted = await prisma.client.delete({ where: { id } });
    return NextResponse.json(deleted);
  } catch (err) {
    console.error("❌ Clients DELETE error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
