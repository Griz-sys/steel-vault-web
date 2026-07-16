import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function getAllowedOrigins() {
  const candidates = [
    process.env.NEXTAUTH_URL,
    process.env.APP_URL,
    process.env.PUBLIC_APP_URL,
    process.env.NEXT_PUBLIC_BASE_URL,
  ].filter(Boolean);

  const origins = new Set();
  for (const c of candidates) {
    try {
      origins.add(new URL(c).origin);
    } catch {
      // ignore malformed env values
    }
  }
  if (process.env.NODE_ENV !== "production") {
    origins.add("http://localhost:3000");
  }
  return origins;
}

// CSRF mitigation for JSON/form APIs: browsers always send Origin (or
// Referer as fallback) on cross-origin fetch/XHR/form submissions, and
// this header cannot be set by an attacker page. Requests without a
// same-origin Origin/Referer are rejected for state-changing methods.
export function checkSameOrigin(req) {
  const method = (req.method || "GET").toUpperCase();
  if (!MUTATING_METHODS.has(method)) return null;

  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const source = origin || referer;
  if (!source) {
    return NextResponse.json({ error: "Missing Origin header" }, { status: 403 });
  }

  try {
    const sourceOrigin = new URL(source).origin;
    if (!getAllowedOrigins().has(sourceOrigin)) {
      return NextResponse.json({ error: "Cross-origin request blocked" }, { status: 403 });
    }
  } catch {
    return NextResponse.json({ error: "Invalid Origin header" }, { status: 403 });
  }
  return null;
}

// Combined auth + CSRF guard for API route handlers.
// Usage:
//   const { blocked, user } = await guardRequest(req, { roles: ["admin"] });
//   if (blocked) return blocked;
export async function guardRequest(req, { roles } = {}) {
  const csrfBlock = checkSameOrigin(req);
  if (csrfBlock) return { blocked: csrfBlock, user: null };

  const session = await getServerSession(authOptions);
  const user = session?.user || null;

  if (!user) {
    return {
      blocked: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
      user: null,
    };
  }

  if (roles && roles.length && !roles.includes(user.userType)) {
    return {
      blocked: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
      user,
    };
  }

  return { blocked: null, user };
}
