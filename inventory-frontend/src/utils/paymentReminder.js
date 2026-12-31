import { API_BASE } from "./api";

export async function createReminderDetailUrl(party, bills, upi, qr) {
  const paths = qr?.querySelectorAll('path');
  const response = await fetch(`${API_BASE}/payment-statements`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ party, upi, qrPath: paths?.[paths.length - 1]?.getAttribute('d'),
      qrViewBox: qr?.getAttribute('viewBox'), bills: bills.map(({ source, date, amount, work }) => ({ source, date, amount, work })) })
  });
  if (!response.ok) throw new Error("Details link nahi bana. Dobara try karo.");
  const { id } = await response.json();
  if (!id) throw new Error("Details link nahi bana.");
  return `${window.location.origin}/payment-detail.html?id=${encodeURIComponent(id)}`;
}

export async function readReminderDetail() {
  const payload = window.location.hash.slice(1);
  if (!payload) throw new Error("Invalid link");
  const decode = value => atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  if (!["g", "j"].includes(payload[0])) {
    const legacy = JSON.parse(new TextDecoder().decode(Uint8Array.from(decode(payload), c => c.charCodeAt(0))));
    if (!Array.isArray(legacy.bills) || !/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(legacy.upi)) throw new Error("Invalid details");
    return legacy;
  }
  const binary = decode(payload.slice(1));
  let bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  if (payload[0] === "g") {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const [party, upi, rows] = JSON.parse(new TextDecoder().decode(bytes));
  if (!Array.isArray(rows) || typeof upi !== "string" || !/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(upi)) throw new Error("Invalid details");
  const bills = rows.map(([source, date, amount, work]) => ({ source, date, amount, work }));
  if (!bills.every(b => Number.isFinite(b.amount) && b.amount >= 0)) throw new Error("Invalid details");
  return { party, upi, bills };
}
