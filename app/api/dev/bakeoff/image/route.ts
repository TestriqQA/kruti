import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { readImage } from "@/lib/bakeoff";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** DEV ONLY. Serves a bake-off image from ./bakeoff/<run>/img. */
export async function GET(req: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return new NextResponse("Not found", { status: 404 });
  }
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return new NextResponse("Sign in first.", { status: 401 });

  try {
    const buf = await readImage(
      req.nextUrl.searchParams.get("run") ?? "",
      req.nextUrl.searchParams.get("file") ?? ""
    );
    if (!buf) return new NextResponse("Not found", { status: 404 });
    return new NextResponse(new Uint8Array(buf), {
      headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600" },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
