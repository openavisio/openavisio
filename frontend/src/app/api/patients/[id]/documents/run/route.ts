import { auth } from "@/auth";
import { NextResponse } from "next/server";
import { backendFetch } from "@/lib/backend";

// A plain route, not a server action: this is polled on every Patient screen, and server
// actions run one after another: a poll would queue with the real work.
export const GET = auth(async (req, context: { params: Promise<{ id: string }> }) => {
  const { id } = await context.params;
  const token = req.auth?.accessToken ?? null;
  if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const since = req.nextUrl.searchParams.get("since");
  const res = await backendFetch(
    `/api/patients/${id}/documents/run${since ? `?since=${encodeURIComponent(since)}` : ""}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) return NextResponse.json({ error: "Not available" }, { status: res.status });
  return NextResponse.json(await res.json(), { headers: { "Cache-Control": "no-store" } });
});
