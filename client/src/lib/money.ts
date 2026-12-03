const fmts = new Map<string, Intl.NumberFormat>();

export function money(minor: number, currency = "INR"): string {
  if (!fmts.has(currency)) {
    fmts.set(currency, new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency }));
  }
  return fmts.get(currency)!.format(minor / 100);
}

/** "1,234.50" -> 123450. Returns null for anything that isn't a valid amount with <= 2 decimals. */
export function parseMoney(input: string): number | null {
  const s = input.replace(/[,\s₹$€£]/g, "");
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}
