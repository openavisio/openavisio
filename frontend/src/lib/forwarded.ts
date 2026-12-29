import { headers } from "next/headers";

// The backend's per-IP limits key on X-Real-IP, which Caddy sets. A call from this server
// carries none, so without passing the visitor's on, every visitor shares one budget.
// Never X-Forwarded-For: the visitor can write into that one.
export async function visitorIp(): Promise<Record<string, string>> {
  try {
    const ip = (await headers()).get("x-real-ip");
    return ip ? { "X-Real-IP": ip } : {};
  } catch {
    return {};  // outside a request
  }
}
