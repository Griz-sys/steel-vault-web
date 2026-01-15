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
    // Handle password separately (store as plaintext)
    if (data.password) {
      clean.password = data.password;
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
    // If a plaintext password was provided in the request, echo it back
    // so admin UI can display it immediately after change.
    if (data.password) {
      return NextResponse.json({ ...updated, password: data.password });
    }

    return NextResponse.json(updated);
  } catch (err) {
    console.error("❌ Users PATCH error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function GET(req, context) {
  try {
    const params = await context.params;
    const id = Number(params.id);
    if (!Number.isFinite(id)) return NextResponse.json({ error: 'invalid id' }, { status: 400 });

    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        email: true,
        contactNo: true,
        address: true,
        gender: true,
        clientId: true,
        createdAt: true,
        relievedDate: true,
        userType: true,
        teaminfo: true,
        password: true,
      },
    });
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });
    return NextResponse.json(user);
  } catch (err) {
    console.error('GET /api/users/[id] error:', err);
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
