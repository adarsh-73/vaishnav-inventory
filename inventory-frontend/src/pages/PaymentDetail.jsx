import React, { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { readReminderDetail } from "../utils/paymentReminder";

export default function PaymentDetail() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { let active = true; readReminderDetail().then(d => active && setData(d)).catch(e => active && setError(e.message)); return () => { active = false; }; }, []);
  if (!data) return <main style={{ padding: 24 }}>{error || "Payment details loading..."}</main>;
  const total = data.bills.reduce((sum, bill) => sum + bill.amount, 0);
  const uri = `upi://pay?${new URLSearchParams({ pa: data.upi, pn: "Vaishnav Motors", am: total.toFixed(2), cu: "INR" })}`;
  return <main style={{ minHeight: "100vh", background: "#f5e9d3", padding: "24px 12px", color: "#422717", fontFamily: "system-ui, sans-serif" }}>
    <article style={{ maxWidth: 560, margin: "auto", background: "#fffaf0", border: "2px solid #b68a42", borderRadius: 18, overflow: "hidden" }}>
      <header style={{ background: "linear-gradient(120deg,#392014,#70451f)", color: "#f4d48c", padding: 24 }}>
        <strong style={{ fontSize: 26 }}>VAISHNAV MOTORS</strong><div>Payment statement</div>
      </header>
      <section style={{ padding: 20 }}>
        <div>Customer · {data.party}</div>
        <h2 style={{ color: "#70451f" }}>Total pending · ₹ {total.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</h2>
        <h3>Bill details</h3>
        {data.bills.map((b, i) => <section key={i} style={{ borderTop: "1px solid #d6bb86", padding: "14px 0" }}>
          <strong>{b.source} · {String(b.date || "").slice(0, 10)}</strong>
          <div style={{ margin: "8px 0" }}>Work / items</div>
          <ul>{String(b.work || "Details unavailable").split(/,\s*/).filter(Boolean).map((item, j) => <li key={j}>{item}</li>)}</ul>
          <strong>Pending · ₹ {b.amount.toLocaleString("en-IN")}</strong>
        </section>)}
        <section style={{ textAlign: "center", borderTop: "1px solid #d6bb86", paddingTop: 18 }}>
          <QRCodeSVG value={uri} size={180} includeMargin /><div>Scan to pay</div><strong>{data.upi}</strong>
          <p><a href={uri} style={{ color: "#70451f" }}>Open UPI payment app</a></p>
        </section>
      </section>
    </article>
  </main>;
}
