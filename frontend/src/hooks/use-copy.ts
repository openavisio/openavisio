import { useState } from "react";
import { useTranslations } from "next-intl";

/** Copy button state. "Copied" only shows once the text is really in the clipboard:
 *  some of these links are shown a single time, and the browser refuses the clipboard
 *  without permission and has none at all on a plain http address. */
export function useCopy() {
  const t = useTranslations("Common");
  const [copied, setCopied] = useState(false);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      alert(t("CopyFailed"));
    }
  }

  return { copied, copy };
}
