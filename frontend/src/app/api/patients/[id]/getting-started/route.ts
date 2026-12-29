import { backendFetch } from "@/lib/backend";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (process.env.DEMO_MODE === "true" || !/^[0-9a-f-]{36}$/i.test(id)) {
    return new Response(null, { status: 404 });
  }
  const res = await backendFetch(`/api/patients/${id}/getting-started`);
  if (!res.ok) return new Response(null, { status: res.status });
  return Response.json(await res.json(), { headers: { "Cache-Control": "private, no-store" } });
}
