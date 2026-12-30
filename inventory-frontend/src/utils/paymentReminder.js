export function reminderDetailUrl(party, bills, upi) {
  const data = { party, upi, bills: bills.map(({ source, date, amount, work }) => ({ source, date, amount, work })) };
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  const encoded = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${window.location.origin}/payment-detail#${encoded}`;
}

export function readReminderDetail() {
  try {
    const raw = window.location.hash.slice(1).replace(/-/g, "+").replace(/_/g, "/");
    const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw), c => c.charCodeAt(0))));
    if (!Array.isArray(data.bills) || typeof data.upi !== "string" || !/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(data.upi)) return null;
    if (!data.bills.every(b => b && Number.isFinite(b.amount) && b.amount >= 0)) return null;
    return data;
  } catch { return null; }
}
