"use client";

import { Copy, Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCopy } from "@/hooks/use-copy";

export function CopyLinkButton({ token }: { token: string }) {
  const { copied, copy } = useCopy();
  const t = useTranslations("Invite");

  return (
    <button
      onClick={() => copy(`${window.location.origin}/register?token=${token}`)}
      className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
    >
      {copied ? <Check className="size-3.5 text-green-600" /> : <Copy className="size-3.5" />}
      {copied ? t("Copied") : t("CopyLink")}
    </button>
  );
}
