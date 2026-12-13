"use server";

import { auth } from "@/auth";
import { revalidatePath } from "next/cache";
import { actionError } from "@/lib/action-errors";
import { backendFetch } from "@/lib/backend";

async function token() {
  const session = await auth();
  return session?.accessToken as string | undefined;
}

export async function createShareLinkAction(
  patientId: string,
  documentIds: string[],
  expiryDays: number,
  handout?: { variant: string; exclude: string[]; lang: string },
): Promise<{ url?: string; id?: string; error?: string }> {
  const t = await token();
  if (!t) return { error: await actionError("Common.NotAuthenticated") };
  if (documentIds.length === 0 && !handout) return { error: await actionError("Common.SelectAtLeastOne") };

  const res = await backendFetch(`/api/patients/${patientId}/share-links`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` },
    body: JSON.stringify({ document_ids: documentIds, expiry_days: expiryDays, handout }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    return { error: data?.detail ?? await actionError("Common.RequestFailed", { status: res.status }) };
  }
  revalidatePath(`/patients/${patientId}`);
  const link = await res.json();
  return { url: link.url, id: link.id };
}

/** Mail a link to one address (#33). The server stores only the token's hash, so the link goes back with the request. */
export async function sendShareLinkEmailAction(
  patientId: string,
  linkId: string,
  url: string,
  email: string,
): Promise<{ error?: string }> {
  const t = await token();
  if (!t) return { error: await actionError("Common.NotAuthenticated") };

  const res = await backendFetch(`/api/patients/${patientId}/share-links/${linkId}/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` },
    body: JSON.stringify({ email, token: url.slice(url.lastIndexOf("/") + 1) }),
  });
  if (res.status === 422) return { error: await actionError("ShareLinks.mailInvalid") };
  if (res.status === 429) return { error: await actionError("ShareLinks.mailTooMany") };
  if (res.status === 503) return { error: await actionError("ShareLinks.mailNotSetUp") };
  if (!res.ok) return { error: await actionError("ShareLinks.mailFailed") };
  revalidatePath(`/patients/${patientId}`);
  return {};
}

export async function addShareLinkDocumentsAction(
  patientId: string,
  linkId: string,
  documentIds: string[],
): Promise<{ error?: string }> {
  const t = await token();
  if (!t) return { error: await actionError("Common.NotAuthenticated") };
  if (documentIds.length === 0) return { error: await actionError("Common.SelectAtLeastOne") };

  const res = await backendFetch(`/api/patients/${patientId}/share-links/${linkId}/documents`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` },
    body: JSON.stringify({ document_ids: documentIds }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    return { error: data?.detail ?? await actionError("Common.RequestFailed", { status: res.status }) };
  }
  revalidatePath(`/patients/${patientId}`);
  return {};
}

export async function revokeShareLinkAction(
  patientId: string,
  linkId: string,
): Promise<{ error?: string }> {
  const t = await token();
  if (!t) return { error: await actionError("Common.NotAuthenticated") };

  const res = await backendFetch(`/api/patients/${patientId}/share-links/${linkId}/revoke`, {
    method: "POST",
    headers: { Authorization: `Bearer ${t}` },
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    return { error: data?.detail ?? await actionError("Common.RequestFailed", { status: res.status }) };
  }
  revalidatePath(`/patients/${patientId}`);
  return {};
}
