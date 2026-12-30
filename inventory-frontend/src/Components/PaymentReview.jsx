import React, { useState } from "react";
import { API_BASE } from "../utils/api";

export default function PaymentReview() {
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");

  async function load(page = 0) {
    setBusy(true);
    setEditing(null);
    try {
      const response = await fetch(`${API_BASE}/invoices/payment-review?page=${page}`);
      if (!response.ok) throw new Error("Review load nahi hua");
      setResult(await response.json());
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  async function save(row) {
    const paid = Number(amount);
    if (amount.trim() === "" || !Number.isFinite(paid) || paid < 0 || paid > row.total || !reason.trim()) {
      setMessage("Sahi paid amount aur correction ka reason bharo.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`${API_BASE}/invoices/${row.id}/payment-review`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paidAmount: paid, expectedPaid: row.paid, expectedRemaining: row.remaining, reason })
      });
      if (!response.ok) throw new Error(response.status === 409 ? "Bill badal gaya hai. Refresh karke dobara dekho." : "Correction save nahi hua.");
      setMessage("Payment balance save ho gaya.");
      await load(result.page);
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  return <section style={{ border: "1px solid #cbd5e1", borderRadius: 12, padding: 16, margin: "16px 0", background: "#f8fafc", color: "#172033" }}>
    <h2 style={{ margin: "0 0 6px" }}>Payment Hisaab Review</h2>
    <p>Har bill ka paid aur udhar verify karo. Sahi paid amount bhar kar correction save karo. Stock aur bill items change nahi honge.</p>
    <button type="button" disabled={busy} onClick={() => { setMessage(""); load(result?.page || 0); }}>Hisaab check / refresh</button>
    {message && <p role="status">{message}</p>}
    {result && <>
      <p>Page {result.page + 1} / {Math.max(1, result.totalPages)} · {result.rows.filter(row => row.issue).length} mismatch</p>
      {result.rows.length === 0 && <p>Koi bill nahi mila.</p>}
      {result.rows.map(row => <div key={row.id} style={{ borderTop: "1px solid #cbd5e1", padding: "12px 0" }}>
        <strong>{row.invoiceNumber || `Bill #${row.id}`} · {row.customerName || "Walk-in"}</strong>
        <div>{row.invoiceDate?.slice(0, 10)} · {row.issue || "Balance matches"}</div>
        <div>Total {row.total ?? "?"} · Paid {row.paid ?? "?"} · Udhar {row.remaining ?? "?"} · History {row.recorded ?? "No entries"} · Daily Book {row.dailyStatus ?? "Not matched"}</div>
        {editing === row.id ? <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
          <input type="number" min="0" step="0.01" placeholder="Actual paid amount" value={amount} onChange={e => setAmount(e.target.value)} />
          <input placeholder="Correction reason" value={reason} onChange={e => setReason(e.target.value)} />
          <button type="button" disabled={busy} onClick={() => save(row)}>Save correction</button>
          <button type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
        </div> : <button type="button" disabled={busy} onClick={() => { setEditing(row.id); setAmount(row.paid == null ? "" : String(row.paid)); setReason(""); setMessage(""); }}>Review / correct</button>}
      </div>)}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" disabled={busy || result.page === 0} onClick={() => load(result.page - 1)}>Previous</button>
        <button type="button" disabled={busy || result.page + 1 >= result.totalPages} onClick={() => load(result.page + 1)}>Next</button>
      </div>
    </>}
  </section>;
}
