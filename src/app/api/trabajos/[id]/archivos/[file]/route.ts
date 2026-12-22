import { z } from "zod";
import { downloadFile, runFiles } from "@/lib/agents/runs";
import { currentUser } from "@/lib/auth";

export async function GET(_: Request, { params }: RouteContext<"/api/trabajos/[id]/archivos/[file]">) {
  if (!(await currentUser())) return new Response(null, { status: 401 });
  const { id, file } = await params;
  try {
    return await send(id, file);
  } catch {
    return new Response("No pude traer el archivo desde Anthropic. Probá de nuevo.", { status: 502 });
  }
}

async function send(id: string, file: string) {
  // Solo archivos de ese trabajo, no cualquiera de la cuenta.
  const found = z.uuid().safeParse(id).success && (await runFiles(id)).find((f) => f.id === file);
  if (!found) return new Response(null, { status: 404 });
  const { body } = await downloadFile(found.id);
  const name = encodeURIComponent(found.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
  return new Response(body, {
    headers: {
      // Lo escribió un agente: siempre se descarga, nunca se abre dentro de la aplicación.
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${name}`,
      "Cache-Control": "private, no-store",
    },
  });
}
