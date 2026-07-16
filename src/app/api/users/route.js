import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma.js";
import bcrypt from "bcryptjs";
import { guardRequest } from "@/lib/apiGuard";

export const runtime = 'nodejs';

// GET /api/users — supports filters and returns key TL fields
export async function GET(req) {
  const { blocked } = await guardRequest(req);
  if (blocked) return blocked;

  try {
    const { searchParams } = new URL(req.url);
    const userType = searchParams.get("userType");
    const clientId = searchParams.get("clientId");

    // Support multiple TL type variants used across branches
    const TL_TYPES = ["TEAM_LEAD", "employee", "Employee", "TEAMLEAD"];
    const where = {};
    if (userType) {
      if (userType.toLowerCase() === "team_lead" || userType.toLowerCase() === "tl") {
        where.userType = { in: TL_TYPES };
      } else {
        where.userType = userType;
      }
    }
    if (clientId) where.clientId = Number(clientId);

    const users = await prisma.user.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        contactNo: true,
        userType: true,
        clientId: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(users);
  } catch (err) {
    console.error("❌ Users GET error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// POST /api/users — create TL/Client PM with safe fields
export async function POST(req) {
  // Creating users (including admin-type accounts) is an admin-only action.
  const { blocked } = await guardRequest(req, { roles: ["admin"] });
  if (blocked) return blocked;

  try {
    const body = await req.json();
    const { userType, password, relievedDate, clientId } = body;
    if (!userType) {
      return NextResponse.json({ error: "userType is required" }, { status: 400 });
    }
    if (!body.name || typeof body.name !== 'string' || !body.name.trim()) {
      return NextResponse.json({ error: "name is required" }, { status: 400 });
    }

    const allowedFields = ["name", "email", "gender", "contactNo", "address"];
    const cleanData = {};
    for (const key of allowedFields) {
      if (body[key] !== undefined) cleanData[key] = body[key];
    }

    const hashedPassword = password ? await bcrypt.hash(password, 10) : "";

    const user = await prisma.user.create({
      data: {
        ...cleanData,
        userType,
        password: hashedPassword,
        relievedDate: relievedDate ? new Date(relievedDate) : null,
        clientId: clientId ? Number(clientId) : null,
      },
    });

    return NextResponse.json({
      id: user.id,
      name: user.name,
      email: user.email,
      contactNo: user.contactNo,
      userType: user.userType,
      clientId: user.clientId,
      createdAt: user.createdAt,
    });
  } catch (err) {
    console.error("❌ Users POST error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
