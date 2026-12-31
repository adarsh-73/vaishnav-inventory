export async function createReminderDetailUrl(party, bills, upi) {
  const rows = bills.map(({ source, date, amount, work }) => [source, String(date || "").slice(0, 10), amount, work]);
  const bytes = new TextEncoder().encode(JSON.stringify([party, upi, rows]));
  const encode = data => {
    let binary = "";
    for (const byte of data) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  };
  let payload = "j" + encode(bytes);
  if (typeof CompressionStream !== "undefined") {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
      const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
      const candidate = "g" + encode(compressed);
      if (candidate.length < payload.length) payload = candidate;
    } catch { /* Plain encoding remains available. */ }
  }
  const base = window.location.hostname === "vaishnav-inventory-frontend.onrender.com"
    ? "https://adarsh-73.github.io/vaishnav-inventory"
    : window.location.origin;
  return `${base}/payment-detail.html#${payload}`;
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
