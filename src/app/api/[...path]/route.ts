import { dispatch } from "@/lib/api/router";
import "@/lib/api/routes/auth";
import "@/lib/api/routes/data";
import "@/lib/api/routes/ai";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

async function handle(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  return dispatch(req, (await params).path);
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
