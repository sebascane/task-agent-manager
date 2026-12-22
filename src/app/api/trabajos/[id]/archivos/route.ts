import { z } from "zod";
import { runFiles } from "@/lib/agents/runs";
import { currentUser } from "@/lib/auth";

export async function GET(_: Request, { params }: RouteContext<"/api/trabajos/[id]/archivos">) {
  if (!(await currentUser())) return new Response(null, { status: 401 });
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return new Response(null, { status: 404 });
  try {
    return Response.json(await runFiles(id.data));
  } catch {
    return new Response(null, { status: 502 });
  }
}
