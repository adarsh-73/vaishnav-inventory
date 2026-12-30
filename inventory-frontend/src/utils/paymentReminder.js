function encode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function createReminderDetailUrl(party, bills, upi) {
  const data = [party, upi, bills.map(b => [b.source, String(b.date || "").slice(0, 10), b.amount, b.work])];
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  let payload = `j${encode(bytes)}`;
  if (typeof CompressionStream !== "undefined") {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
    const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
    const candidate = `g${encode(compressed)}`;
    if (candidate.length < payload.length) payload = candidate;
  }
  return `${window.location.origin}/payment-detail#${payload}`;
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
