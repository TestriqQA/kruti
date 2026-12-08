import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import {
  BAKEOFF_ENGINES,
  createRun,
  getRunState,
  listBakeoff,
  runCell,
  saveRating,
  type BakeoffEngine,
} from "@/lib/bakeoff";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * DEV ONLY. 404s in production. Thin wrapper over lib/bakeoff.ts.
 *
 *   GET                 - run ids + preset configs in ./bakeoff/*.json
 *   GET ?run=<id>       - config, cells, briefs, blind map, ratings
 *   POST {action:"create", engines, runs, pairs}
 *   POST {action:"cell", run, pairKey, engine, n}   - draw one image (paid)
 *   POST {action:"rate", run, rating}
 */
async function guard(): Promise<{ userId: string } | NextResponse> {
  if (process.env.NODE_ENV === "production") {
    return new NextResponse("Not found", { status: 404 });
  }
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  return { userId: session.user.id };
}

export async function GET(req: NextRequest) {
  const g = await guard();
  if (g instanceof NextResponse) return g;
  const runId = req.nextUrl.searchParams.get("run");
  try {
    if (!runId) return NextResponse.json(await listBakeoff());
    const state = await getRunState(runId);
    if (!state) return NextResponse.json({ error: "Run not found." }, { status: 404 });
    return NextResponse.json(state);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}

export async function POST(req: NextRequest) {
  const g = await guard();
  if (g instanceof NextResponse) return g;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    if (body.action === "create") {
      const config = await createRun(g.userId, {
        engines: body.engines as string[] | undefined,
        runs: body.runs as number | undefined,
        pairs: body.pairs as never,
      });
      return NextResponse.json(config);
    }
    if (body.action === "cell") {
      const engine = String(body.engine) as BakeoffEngine;
      if (!(BAKEOFF_ENGINES as readonly string[]).includes(engine)) {
        return NextResponse.json({ error: "Unknown engine." }, { status: 400 });
      }
      const cell = await runCell(
        String(body.run),
        g.userId,
        String(body.pairKey),
        engine,
        Number(body.n)
      );
      return NextResponse.json(cell);
    }
    if (body.action === "rate") {
      await saveRating(String(body.run), body.rating as never);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}
