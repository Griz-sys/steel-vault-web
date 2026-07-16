// app/api/roles/[id]/route.js
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma.js";
import { guardRequest } from "@/lib/apiGuard";

// ✅ Update role
export async function PUT(req, { params }) {
  const { blocked } = await guardRequest(req, { roles: ["admin"] });
  if (blocked) return blocked;

  const { id } = await params;
  const body = await req.json();

  const updatedRole = await prisma.role.update({
    where: { id: Number(id) },
    data: {
      name: body.name,
      parentRole: body.parentRole,
      selectedUsers: body.selectedUsers,
      menuPermissions: body.menuPermissions,
      customPermissions: body.customPermissions,
      projectWise: body.projectWise,
    },
  });

  return NextResponse.json(updatedRole);
}

// ✅ Delete role
export async function DELETE(req, { params }) {
  const { blocked } = await guardRequest(req, { roles: ["admin"] });
  if (blocked) return blocked;

  const { id } = await params;
  await prisma.role.delete({ where: { id: Number(id) } });
  return NextResponse.json({ message: "Role deleted successfully" });
}
