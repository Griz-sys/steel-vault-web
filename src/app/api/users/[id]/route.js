import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma.js";
import bcrypt from "bcryptjs";

export const runtime = 'nodejs';

export async function PATCH(req, context) {
  try {
    const params = await context.params;
    const id = Number(params.id);
    const data = await req.json();
    // Only allow a safe subset of fields to be updated
    const allowed = [
      'name', 'email', 'contactNo', 'address', 'gender', 'clientId', 'relievedDate', 'teaminfo', 'userType'
    ];
    const clean = {};
    for (const k of allowed) {
      if (data[k] !== undefined) clean[k] = data[k];
    }
    // Handle password separately (hash it)
    if (data.password) {
      clean.password = await bcrypt.hash(String(data.password), 10);
    }
    // Parse clientId as number if provided
    if (clean.clientId !== undefined && clean.clientId !== null) {
      clean.clientId = Number(clean.clientId) || null;
    }
    // Parse relievedDate
    if (clean.relievedDate) {
      clean.relievedDate = new Date(clean.relievedDate);
    }

    const updated = await prisma.user.update({ where: { id }, data: clean });
    return NextResponse.json(updated);
  } catch (err) {
    console.error("❌ Users PATCH error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(req, context) {
  try {
    const params = await context.params;
    const id = Number(params.id);
    
    // Check if user exists
    const exists = await prisma.user.findUnique({ where: { id } });
    if (!exists) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    
    const deleted = await prisma.user.delete({ where: { id } });
    return NextResponse.json(deleted);
  } catch (err) {
    console.error("❌ Users DELETE error:", err);
    const status = String(err.code) === 'P2025' ? 404 : String(err.code) === 'P2003' ? 409 : 500;
    return NextResponse.json({ error: err.message }, { status });
  }
}
