import { syncRuns } from "@/lib/agents/runs";
import { currentUser } from "@/lib/auth";

export async function POST() {
  if (!(await currentUser())) return new Response(null, { status: 401 });
  return Response.json(await syncRuns());
}
