// § 3 SchwbAwV, a closed list (ADR 065); key is the message id, "1. Kl." has dots
export const MERKZEICHEN: { code: string; key: string }[] = [
  { code: "G", key: "G" }, { code: "aG", key: "aG" }, { code: "H", key: "H" }, { code: "B", key: "B" },
  { code: "Bl", key: "Bl" }, { code: "Gl", key: "Gl" }, { code: "TBl", key: "TBl" }, { code: "RF", key: "RF" },
  { code: "1. Kl.", key: "Kl1" },
];
export const merkzeichenKey = (code: string) => MERKZEICHEN.find((m) => m.code === code)?.key ?? code;
export const SCHWERBEHINDERT_FROM = 50; // § 2 Abs. 2 SGB IX
