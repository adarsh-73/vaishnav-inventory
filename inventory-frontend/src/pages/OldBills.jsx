import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { API_BASE } from "../utils/api";
import { printInvoiceElement, invoiceInkPrintStyles } from "../utils/printInvoice";
import { createInvoicePdf } from "../utils/invoicePdf";
import PaymentReview from "../Components/PaymentReview";
import { QRCodeSVG } from "qrcode.react";

async function fetchPendingPages(path, signal) {
  const rows = [];
  const seen = new Set();
  for (let page = 0; ; page++) {
    const response = await fetch(`${API_BASE}${path}?size=300&page=${page}`, { signal });
    if (!response.ok) throw new Error("Pending records load nahi hue. Dobara try karo.");
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error("Pending records ka format sahi nahi hai.");
    let added = 0;
    for (const item of data) {
      if (item.id != null && seen.has(item.id)) continue;
      if (item.id != null) seen.add(item.id);
      rows.push(item);
      added++;
    }
    if (data.length && !added) throw new Error("Server ne same page dobara bheja. Refresh karein.");
    if (data.length < 300) return rows;
  }
}

async function loadPendingRecords() {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 30000);
  try {
    return await Promise.all([
      fetchPendingPages("/invoices/pending-udhar", controller.signal),
      fetchPendingPages("/daily-book/udhar", controller.signal)
    ]);
  } catch (error) {
    if (error.name === "AbortError") throw new Error("Server response mein der ho rahi hai. Refresh se dobara try karein.");
    throw error;
  } finally {
    window.clearTimeout(timeout);
    controller.abort();
  }
}

function DueReminder({ row, pendingInvoices, pendingDailyEntries, onClose }) {
  const [bills, setBills] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [upi] = useState(() => localStorage.getItem("reminderUpiId") || "7985433770@hdfc");
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const pending = pendingInvoices;
        const dailyEntries = pendingDailyEntries;
        const partyKey = normalizeParty(row.party);
        const phoneKey = value => String(value || "").replace(/\D/g, "").slice(-10);
        const selectedPhone = phoneKey(row.invoice?.customer?.mobileNumber);
        const found = pending.filter(b =>
          normalizeParty(b.customer?.customerName || "Customer") === partyKey &&
          (!selectedPhone || !phoneKey(b.customer?.mobileNumber) || phoneKey(b.customer?.mobileNumber) === selectedPhone ||
            b.customer?.id === row.invoice?.customer?.id)
        );
        if (active) {
          const unique = [...new Map(found.map(b => [b.id, b])).values()];
          const manual = dailyEntries.filter(e => e.paymentStatus === "udhar" && normalizeParty(e.partyName || "Party") === normalizeParty(row.party) && !String(e.note || "").toLowerCase().includes("invoice "));
          setBills([...unique.map(b => ({
            source: b.invoiceNumber || `Bill ${b.id}`,
            date: b.invoiceDate || b.createdDate,
            amount: Number(b.remainingAmount || 0),
            work: (b.invoiceItems || []).map(i => `${i.description || i.productInvoiceitem?.productName || "Item"}${Number(i.quantity || 1) > 1 ? ` x ${i.quantity}` : ""}`).join(", "),
            invoice: {
              vehicle: b.vehicleNumber || "",
              total: Number(b.totalAmount || 0),
              paid: Number(b.paidAmount || 0),
              discount: Number(b.discountAmount || 0),
              discountNote: b.discountNote || "",
              items: (b.invoiceItems || []).map(i => ({
                description: i.description || i.productInvoiceitem?.productName || "Item",
                quantity: Number(i.quantity || 0),
                rate: Number(i.sellPrice || 0),
                amount: Number(i.totalPrice || 0),
                returned: Number(i.returnedQuantity || 0)
              }))
            }
          })), ...manual.map(e => ({ source: "Daily Book", date: e.entryDate, amount: Number(e.amount || 0), work: e.note || "" }))]);
        }
      } catch (e) { if (active) setError(e.message); }
      finally { if (active) setLoading(false); }
    }
    load();
    return () => { active = false; };
  }, [row, pendingInvoices, pendingDailyEntries]);
  const total = bills.reduce((sum, b) => sum + b.amount, 0);
  const validUpi = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(upi.trim());
  const [bannerFile, setBannerFile] = useState(null);
  const qrRef = useRef(null);
  const paymentUri = "upi://pay?" + new URLSearchParams({ pa: upi.trim(), pn: "Vaishnav Motors", am: total.toFixed(2), cu: "INR" });
  useEffect(() => {
    setBannerFile(null);
    if (loading || !bills.length || !validUpi || total <= 0 || !qrRef.current) return undefined;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1000;
      canvas.height = 830;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      const gradient = ctx.createLinearGradient(0, 0, 1000, 830);
      gradient.addColorStop(0, "#392014");
      gradient.addColorStop(1, "#70451f");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 1000, 830);
      ctx.strokeStyle = "#d5ad63";
      ctx.lineWidth = 3;
      ctx.strokeRect(20, 20, 960, 790);
      ctx.textAlign = "center";
      ctx.fillStyle = "#f4d48c";
      ctx.font = "bold 43px Georgia";
      ctx.fillText("VAISHNAV MOTORS", 500, 93, 880);
      ctx.font = "25px sans-serif";
      ctx.fillText("PAYMENT REMINDER · " + row.party, 500, 144, 880);
      ctx.fillStyle = "#fff4dc";
      ctx.font = "30px sans-serif";
      ctx.fillText("Total pending", 500, 220);
      ctx.fillStyle = "#f4d48c";
      ctx.font = "bold 62px sans-serif";
      ctx.fillText("Rs. " + total.toLocaleString("en-IN"), 500, 300, 880);
      ctx.font = "25px sans-serif";
      ctx.fillText("Click here for details", 500, 365);
      ctx.fillRect(380, 373, 240, 2);
      ctx.fillStyle = "white";
      ctx.fillRect(355, 398, 290, 290);
      const svg = qrRef.current;
      const viewBox = svg.viewBox.baseVal;
      ctx.save();
      ctx.translate(365, 408);
      ctx.scale(270 / viewBox.width, 270 / viewBox.height);
      ctx.translate(-viewBox.x, -viewBox.y);
      for (const path of svg.querySelectorAll("path")) {
        ctx.fillStyle = path.getAttribute("fill") || "black";
        ctx.fill(new Path2D(path.getAttribute("d")));
      }
      ctx.restore();
      ctx.fillStyle = "#f4d48c";
      ctx.font = "bold 27px sans-serif";
      ctx.fillText("Scan to pay", 500, 731);
      ctx.font = "22px sans-serif";
      ctx.fillText(upi.trim(), 500, 769, 880);
      let active = true;
      import("jspdf").then(({ jsPDF }) => {
      if (!active) return;
        const pdf = new jsPDF({ unit: "mm", format: "a4" });
        pdf.addImage(canvas.toDataURL("image/png"), "PNG", 10, 10, 190, 157.7);
        // Embed the bill so it remains available offline.
        pdf.link(18, 64, 174, 21, { pageNumber: 2, magFactor: "Fit" });
        pdf.addPage();
        const confirmation = document.createElement("canvas");
        confirmation.width = 1000;
        confirmation.height = 1414;
        const pen = confirmation.getContext("2d");
        if (!pen) throw new Error("Canvas unavailable");
        pen.fillStyle = "#f5e9d3"; pen.fillRect(0, 0, 1000, 1414);
        pen.fillStyle = "#392014"; pen.fillRect(60, 430, 880, 520);
        pen.textAlign = "center"; pen.fillStyle = "#f4d48c";
        pen.font = "bold 42px Georgia"; pen.fillText("VAISHNAV MOTORS", 500, 520, 800);
        pen.font = "bold 34px sans-serif"; pen.fillText("Open bill details?", 500, 640, 800);
        pen.font = "26px sans-serif"; pen.fillText(row.party, 500, 700, 800);
        pen.fillStyle = "#d5ad63"; pen.fillRect(180, 765, 280, 90); pen.fillRect(540, 765, 280, 90);
        pen.fillStyle = "#392014"; pen.font = "bold 32px sans-serif";
        pen.fillText("Yes, open", 320, 822); pen.fillText("Back", 680, 822);
        pdf.addImage(confirmation.toDataURL("image/png"), "PNG", 0, 0, 210, 297);
        pdf.link(12, 151, 91, 39, { pageNumber: 3, magFactor: "Fit" });
        pdf.link(107, 151, 91, 39, { pageNumber: 1, magFactor: "Fit" });
        pdf.addPage();
        let y = 20;
        const heading = () => {
          pdf.setFillColor(57, 32, 20); pdf.rect(0, 0, 210, 28, "F");
          pdf.setTextColor(244, 212, 140); pdf.setFont("helvetica", "bold"); pdf.setFontSize(17);
          pdf.text("VAISHNAV MOTORS", 105, 17, { align: "center" });
          pdf.setTextColor(66, 39, 23); pdf.setFontSize(11); y = 40;
        };
        const line = (value, bold = false) => {
          pdf.setFont("helvetica", bold ? "bold" : "normal");
          const parts = pdf.splitTextToSize(String(value || "-"), 176);
          for (const part of parts) {
            if (y > 270) { pdf.addPage(); heading(); }
            pdf.text(part, 17, y); y += 6;
          }
        };
        heading();
        line("Customer: " + row.party, true);
        line("Total pending: Rs. " + total.toFixed(2), true);
        for (const bill of bills) {
          y += 5;
          line(bill.source + " | " + String(bill.date || "").slice(0, 10), true);
          if (bill.invoice?.vehicle) line("Vehicle: " + bill.invoice.vehicle);
          if (bill.invoice?.items?.length) {
            for (const item of bill.invoice.items) {
              line(item.description + " | Qty " + item.quantity + " | Rs. " + item.rate.toFixed(2) + " | Rs. " + item.amount.toFixed(2));
            }
            line("Bill total: Rs. " + bill.invoice.total.toFixed(2));
            line("Paid: Rs. " + bill.invoice.paid.toFixed(2));
          } else line("Work: " + (bill.work || "-"));
          line("Pending: Rs. " + bill.amount.toFixed(2), true);
        }
        setBannerFile(new File([pdf.output("blob")], "Vaishnav-Payment-Reminder.pdf", { type: "application/pdf" }));
      }).catch(() => { if (active) setError("PDF banner nahi bana. Dobara try karein."); });
      return () => { active = false; };
    } catch {
      setError("QR banner nahi bana. Dobara try karein.");
    }
    return undefined;
  }, [loading, bills, validUpi, total, upi, row.party]);
  function saveBanner() {
    if (!bannerFile) return;
    const url = URL.createObjectURL(bannerFile);
    const link = document.createElement("a");
    link.href = url;
    link.download = bannerFile.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function sendReminder() {
    if (!bannerFile) return;
    localStorage.setItem("reminderUpiId", upi.trim());
    if (navigator.share && navigator.canShare?.({ files: [bannerFile] })) {
      try { await navigator.share({ files: [bannerFile] }); }
      catch (e) { if (e.name !== "AbortError") setError("PDF share nahi hui. Dobara try karein."); }
      return;
    }
    saveBanner();
    setError("PDF download ho gayi. WhatsApp chat mein document ke roop mein attach karein.");
  }
  return <div role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "#0008", zIndex: 1000, display: "grid", placeItems: "center", padding: 16 }}>
    <section style={{ background: "white", color: "#172033", borderRadius: 14, padding: 20, width: "min(560px, 90vw)", maxHeight: "80vh", overflowY: "auto" }}>
      <div style={{ background: "linear-gradient(120deg,#392014,#70451f)", color: "#f4d48c", borderRadius: 10, padding: 18, textAlign: "center" }}>
        <strong style={{ fontSize: 22 }}>VAISHNAV MOTORS</strong>
        <div style={{ color: "#fff4dc" }}>{loading ? "Loading..." : "Total pending · Rs. " + total.toLocaleString("en-IN")}</div>
      </div>
      {!loading && validUpi && total > 0 && <div ref={node => { qrRef.current = node?.querySelector("svg") || null; }} style={{ position: "absolute", left: -10000, pointerEvents: "none" }} aria-hidden="true">
        <QRCodeSVG value={paymentUri} size={160} includeMargin />
      </div>}
      {error && <p role="alert">{error}</p>}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
        <button type="button" disabled={!bannerFile || !validUpi} onClick={sendReminder}>Send Reminder</button>
        <button type="button" onClick={onClose}>Close</button>
      </div>
    </section>
  </div>;
}

function PartyPayment({ party, invoices, onClose, onSaved }) {
  const bills = useMemo(() => invoices.filter(b =>
    normalizeParty(b.customer?.customerName || "Customer") === normalizeParty(party) && Number(b.remainingAmount) > 0
  ).sort((a, b) => Number(a.remainingAmount) - Number(b.remainingAmount) || a.id - b.id), [invoices, party]);
  const storageKey = "vaishnav_party_payment_" + encodeURIComponent(normalizeParty(party));
  const [savedPlan] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(storageKey) || "null"); } catch { return null; }
  });
  const [plan, setPlan] = useState(savedPlan);
  const [form, setForm] = useState(() => savedPlan?.form || { ...emptyPaymentForm(), receivedFrom: party });
  const [allocation, setAllocation] = useState(() => savedPlan?.allocation || []);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const money = n => "Rs. " + Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 });
  const cents = n => Math.round(Number(n || 0) * 100);
  const totalDue = bills.reduce((sum, b) => sum + cents(b.remainingAmount), 0);
  const allocated = allocation.reduce((sum, a) => sum + cents(a.amount), 0);
  function autoAllocate(value) {
    let left = Math.max(0, cents(value));
    setAllocation(bills.map(b => {
      const amount = Math.min(left, cents(b.remainingAmount));
      left -= amount;
      return { id: b.id, source: b.invoiceNumber || "Bill " + b.id, due: Number(b.remainingAmount), amount: amount ? (amount / 100).toFixed(2) : "" };
    }));
  }
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    let current = plan;
    if (!current) {
      if (cents(form.amount) <= 0 || allocated !== cents(form.amount) || allocation.some(a => cents(a.amount) < 0 || cents(a.amount) > cents(a.due))) {
        setFeedback("Bill allocation ka total received amount ke barabar hona chahiye.");
        return;
      }
      current = { form, allocation, entries: allocation.filter(a => cents(a.amount) > 0).map(a => ({
        id: a.id, amount: cents(a.amount) / 100, requestKey: createPaymentRequestKey(), done: false
      })) };
      try { sessionStorage.setItem(storageKey, JSON.stringify(current)); }
      catch { setFeedback("Payment recovery storage unavailable. Payment save nahi ki gayi."); return; }
      setPlan(current);
    }
    setBusy(true);
    setFeedback("");
    try {
      for (const entry of current.entries) {
        if (entry.done) continue;
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 90000);
        try {
          const response = await fetch(API_BASE + "/invoices/" + entry.id + "/payments", {
            method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
            body: JSON.stringify({ ...current.form, amount: entry.amount, requestKey: entry.requestKey,
              note: ["Customer payment", current.form.note].filter(Boolean).join(" · ") })
          });
          if (!response.ok) throw new Error("Bill " + entry.id + " save nahi hua.");
          await response.json();
          entry.done = true;
          sessionStorage.setItem(storageKey, JSON.stringify(current));
          setPlan({ ...current });
        } finally { window.clearTimeout(timer); }
      }
      sessionStorage.removeItem(storageKey);
      onSaved();
    } catch {
      setFeedback("Kuch payments ka response nahi mila. Retry karein. Same payment keys use hongi, duplicate entry nahi banegi.");
    } finally { setBusy(false); }
  }
  return <div role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "#0008", zIndex: 1000, display: "grid", placeItems: "center", padding: 12 }}>
    <form onSubmit={submit} style={{ background: "white", color: "#172033", borderRadius: 12, padding: 20, width: "min(620px, 94vw)", maxHeight: "88vh", overflowY: "auto" }}>
      <h2>Receive payment · {party}</h2>
      <p>Total pending · {money(totalDue / 100)}</p>
      <fieldset disabled={Boolean(plan) || busy} style={{ border: 0, padding: 0 }}>
        <div style={paymentFormGrid}>
          <label>Received amount<input required type="number" min=".01" step=".01" max={totalDue / 100} value={form.amount} style={inputStyle}
            onChange={e => { setForm({ ...form, amount: e.target.value }); autoAllocate(e.target.value); }} /></label>
          <label>Date<input required type="date" value={form.paymentDate} style={inputStyle} onChange={e => setForm({ ...form, paymentDate: e.target.value })} /></label>
          <label>Mode<select value={form.paymentMethod} style={inputStyle} onChange={e => setForm({ ...form, paymentMethod: e.target.value })}>{["Cash", "UPI", "Bank Transfer", "Cheque", "Other"].map(m => <option key={m}>{m}</option>)}</select></label>
          <label>Kisne jama kiya<input required value={form.receivedFrom} style={inputStyle} onChange={e => setForm({ ...form, receivedFrom: e.target.value })} /></label>
          <label>Payment liya<input value={form.receivedBy} style={inputStyle} onChange={e => setForm({ ...form, receivedBy: e.target.value })} /></label>
          <label>Note<input value={form.note} style={inputStyle} onChange={e => setForm({ ...form, note: e.target.value })} /></label>
        </div>
        <h3>Bill-wise allocation</h3>
        <p>Amount chhote bill se automatically lagta hai. Har bill ka amount badal sakte hain.</p>
        {bills.map(b => {
          const a = allocation.find(item => item.id === b.id);
          return <div key={b.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 0", borderBottom: "1px solid #ddd" }}>
            <div style={{ flex: 1 }}>{b.invoiceNumber || "Bill " + b.id} · {formatDate(b.invoiceDate)}<br />Due {money(b.remainingAmount)}</div>
            <input aria-label={"Payment for bill " + b.id} type="number" min="0" step=".01" max={b.remainingAmount} value={a?.amount || ""} placeholder="0" style={{ ...inputStyle, width: 100 }}
              onChange={e => setAllocation(old => {
                const next = bills.map(x => old.find(y => y.id === x.id) || { id: x.id, source: x.invoiceNumber || "Bill " + x.id, due: Number(x.remainingAmount), amount: "" });
                return next.map(x => x.id === b.id ? { ...x, amount: e.target.value } : x);
              })} />
          </div>;
        })}
      </fieldset>
      <p>Allocated {money(allocated / 100)} · Unallocated {money((cents(form.amount) - allocated) / 100)}</p>
      {feedback && <p role="alert">{feedback}</p>}
      <button type="submit" disabled={busy || (!plan && (!bills.length || allocated <= 0 || allocated !== cents(form.amount)))} style={paidBtn}>{busy ? "Saving..." : plan ? "Resume payment" : "Save payment"}</button>
      <button type="button" disabled={busy} onClick={onClose} style={secondaryBtn}>Close</button>
    </form>
  </div>;
}

function PartyPaymentHistory({ party, revision }) {
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState("loading");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 30000);
    let active = true;
    setStatus("loading");
    fetch(API_BASE + "/invoices/party-payment-history?party=" + encodeURIComponent(party), { signal: controller.signal })
      .then(response => { if (!response.ok) throw new Error(); return response.json(); })
      .then(data => { if (active) { setRows(Array.isArray(data) ? data : []); setStatus("ready"); } })
      .catch(() => { if (active) setStatus("error"); })
      .finally(() => window.clearTimeout(timer));
    return () => { active = false; controller.abort(); window.clearTimeout(timer); };
  }, [party, revision, retry]);
  return <section style={paymentHistoryPanel}>
    <h3>Customer payment history · {party}</h3>
    {status === "loading" ? <p>History loading...</p> : status === "error"
      ? <p>History load nahi hui. <button onClick={() => setRetry(n => n + 1)}>Retry</button></p>
      : !rows.length ? <p>Abhi payment entries nahi hain.</p>
      : <div style={{ overflowX: "auto" }}><table style={miniTable}>
        <thead><tr>{["Date", "Bill", "Amount", "Jama kiya", "Mode", "Received by / Note"].map(h => <th key={h} style={miniTh}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={r.id}>
          <td style={miniTd}>{formatDate(r.paymentDate)}</td><td style={miniTd}>{r.invoiceNumber}</td>
          <td style={miniTd}>Rs. {Number(r.amount).toFixed(2)}</td><td style={miniTd}>{r.receivedFrom || "-"}</td>
          <td style={miniTd}>{r.paymentMethod || "-"}</td><td style={miniTd}>{[r.receivedBy, r.note].filter(Boolean).join(" · ") || "-"}</td>
        </tr>)}</tbody>
      </table></div>}
  </section>;
}

function OldBills() {
  const [partyPayment, setPartyPayment] = useState("");
  const [paymentRevision, setPaymentRevision] = useState(0);
  const [reminderRow, setReminderRow] = useState(null);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [invoices, setInvoices] = useState([]);
  const [dailyBookEntries, setDailyBookEntries] = useState([]);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [searchBy, setSearchBy] = useState("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [showReturnPanel, setShowReturnPanel] = useState(false);
  const [returnReason, setReturnReason] = useState("");
  const [returnQuantities, setReturnQuantities] = useState({});
  const [storageStats, setStorageStats] = useState(null);
  const [retentionYears, setRetentionYears] = useState(2);
  const [cleanupPreview, setCleanupPreview] = useState(null);
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [paymentHistory, setPaymentHistory] = useState([]);
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [paymentForm, setPaymentForm] = useState(emptyPaymentForm());
  const [paymentChoice, setPaymentChoice] = useState("custom");
  const paymentFormRef = useRef(null);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [paymentWaitSeconds, setPaymentWaitSeconds] = useState(0);
  const [paymentFeedback, setPaymentFeedback] = useState(null);
  const paymentRequestKeyRef = useRef(null);
  const paymentHistoryRequestRef = useRef(0);
  const isUdharMode = searchParams.get("udhar") === "1";
  const selectedUdharParty = searchParams.get("party") || "";

  const loadInvoices = useCallback(async ({ silent = false } = {}) => {
    setLoading(true);
    try {
      let data, dailyBookData;
      if (isUdharMode) {
        [data, dailyBookData] = await loadPendingRecords();
      } else {
        const response = await fetch(`${API_BASE}/invoices/recent?limit=100`);
        if (!response.ok) throw new Error("Bills load nahi hue");
        data = await response.json();
        dailyBookData = [];
      }
      const unique = isUdharMode
        ? [...new Map((Array.isArray(data) ? data : []).map(b => [b.id, b])).values()]
        : uniqueInvoicesByNumber(Array.isArray(data) ? data : []);
      setInvoices(unique);
      setDailyBookEntries(Array.isArray(dailyBookData) ? dailyBookData : []);
      setSelectedInvoice((current) => current || unique[0] || null);
      fetch(`${API_BASE}/invoices/storage-stats`)
        .then((response) => response.ok ? response.json() : null)
        .then((stats) => stats && setStorageStats(stats))
        .catch(() => {});
    } catch (error) {
      if (!silent) alert(`Old bills / udhar load error: ${error.message}`);
    } finally {
      setLoading(false);
    }
  }, [isUdharMode]);

  const refreshPaymentHistory = useCallback(async (invoiceId) => {
    const requestId = ++paymentHistoryRequestRef.current;
    try {
      const response = await fetch(`${API_BASE}/invoices/${invoiceId}/payments`);
      if (!response.ok) throw new Error("Payment history load nahi hui");
      const rows = await response.json();
      if (requestId === paymentHistoryRequestRef.current) {
        setPaymentHistory(Array.isArray(rows) ? rows : []);
      }
      return Array.isArray(rows) ? rows : [];
    } catch (error) {
      if (requestId === paymentHistoryRequestRef.current) console.error(error);
      return null;
    }
  }, []);

  useEffect(() => {
    loadInvoices();
  }, [loadInvoices]);

  useEffect(() => {
    if (!selectedInvoice?.id) {
      setPaymentHistory([]);
      return undefined;
    }
    refreshPaymentHistory(selectedInvoice.id);
    return () => { paymentHistoryRequestRef.current += 1; };
  }, [selectedInvoice?.id, refreshPaymentHistory]);

  useEffect(() => {
    if (!paymentBusy) {
      setPaymentWaitSeconds(0);
      return undefined;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => setPaymentWaitSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [paymentBusy]);

  useEffect(() => {
    if (!showPaymentForm) return;
    const frame = window.requestAnimationFrame(() => {
      paymentFormRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [showPaymentForm]);

  useEffect(() => {
    const qParam = searchParams.get("q");
    const searchByParam = searchParams.get("searchBy");
    setQuery(qParam || "");
    if (searchByParam) setSearchBy(searchByParam);
  }, [searchParams]);

  const filteredInvoices = useMemo(() => {
    const text = query.trim().toLowerCase();
    const udharOnly = isUdharMode;
    let nextInvoices = udharOnly
      ? invoices.filter((invoice) => Number(invoice.remainingAmount || 0) > 0)
      : invoices;

    if (udharOnly && selectedUdharParty) {
      nextInvoices = nextInvoices.filter((invoice) =>
        normalizeParty(invoice.customer?.customerName || "Customer") === normalizeParty(selectedUdharParty)
      );
    }

    if (!text) return nextInvoices;

    return nextInvoices.filter((invoice) => {
      const fields = {
        billNo: invoice.invoiceNumber,
        customer: invoice.customer?.customerName,
        mobile: invoice.customer?.mobileNumber,
        vehicle: invoice.vehicleNumber,
        date: String(invoice.invoiceDate || invoice.createdDate || "").slice(0, 10),
        amount: invoice.totalAmount,
        item: (invoice.invoiceItems || []).map((item) => `${item.description || ""} ${item.productInvoiceitem?.productName || ""}`).join(" ")
      };

      if (searchBy === "all") {
        return Object.values(fields).join(" ").toLowerCase().includes(text);
      }

      return String(fields[searchBy] || "").toLowerCase().includes(text);
    });
  }, [invoices, isUdharMode, query, searchBy, selectedUdharParty]);

  const filteredDailyBookUdhar = useMemo(() => {
    if (!isUdharMode) return [];
    const text = query.trim().toLowerCase();
    let pending = dailyBookEntries.filter((entry) => {
      if (entry.paymentStatus !== "udhar") return false;
      const note = String(entry.note || "").toLowerCase();
      const alreadyShownAsBill = note.includes("invoice ")
        && invoices.some((invoice) => invoice.invoiceNumber && note.includes(String(invoice.invoiceNumber).toLowerCase()));
      return !alreadyShownAsBill;
    });

    if (selectedUdharParty) {
      pending = pending.filter((entry) =>
        normalizeParty(entry.partyName || "Party") === normalizeParty(selectedUdharParty)
      );
    }

    if (!text) return pending;

    return pending.filter((entry) => {
      const fields = {
        customer: entry.partyName,
        date: entry.entryDate || entry.createdDate,
        amount: entry.amount,
        item: entry.note,
        all: [entry.partyName, entry.note, entry.entryType, entry.incomeCategory, entry.amount, entry.entryDate].join(" ")
      };

      if (searchBy === "all" || searchBy === "billNo" || searchBy === "mobile" || searchBy === "vehicle") {
        return fields.all.toLowerCase().includes(text);
      }

      return String(fields[searchBy] || "").toLowerCase().includes(text);
    });
  }, [dailyBookEntries, invoices, isUdharMode, query, searchBy, selectedUdharParty]);

  const allUdharRows = useMemo(() => {
    if (!isUdharMode) return [];

    const billRows = filteredInvoices.map((invoice) => ({
      id: `bill-${invoice.id}`,
      kind: "bill",
      invoice,
      type: "Bill",
      party: invoice.customer?.customerName || "Customer",
      date: formatDate(invoice.invoiceDate || invoice.createdDate),
      source: invoice.invoiceNumber || `Bill ${invoice.id}`,
      note: (invoice.invoiceItems || []).map((item) => item.description || item.productInvoiceitem?.productName).filter(Boolean).join(", "),
      amount: Number(invoice.remainingAmount || 0)
    }));

    const dailyRows = filteredDailyBookUdhar.map((entry) => ({
      id: `daily-${entry.id}`,
      kind: "daily",
      entry,
      type: "Daily Book",
      party: entry.partyName || "Party",
      date: formatDate(entry.entryDate || entry.createdDate),
      source: entry.entryType || "-",
      note: entry.note || "-",
      amount: Number(entry.amount || 0)
    }));

    return [...dailyRows, ...billRows].sort((a, b) => b.amount - a.amount);
  }, [filteredDailyBookUdhar, filteredInvoices, isUdharMode]);

  const allPendingUdharRows = useMemo(() => {
    if (!isUdharMode) return [];
    const billRows = invoices
      .filter((invoice) => Number(invoice.remainingAmount || 0) > 0)
      .map((invoice) => ({
        party: invoice.customer?.customerName || "Customer",
        amount: Number(invoice.remainingAmount || 0)
      }));
    const dailyRows = dailyBookEntries
      .filter((entry) => {
        if (entry.paymentStatus !== "udhar") return false;
        const note = String(entry.note || "").toLowerCase();
        const alreadyShownAsBill = note.includes("invoice ")
          && invoices.some((invoice) => invoice.invoiceNumber && note.includes(String(invoice.invoiceNumber).toLowerCase()));
        return !alreadyShownAsBill;
      })
      .map((entry) => ({
        party: entry.partyName || "Party",
        amount: Number(entry.amount || 0)
      }));
    return [...billRows, ...dailyRows];
  }, [dailyBookEntries, invoices, isUdharMode]);

  const udharPartyTotals = useMemo(() => {
    const totals = new Map();
    allPendingUdharRows.forEach((row) => {
      const party = String(row.party || "").trim().replace(/\s+/g, " ") || "Party";
      const key = normalizeParty(party);
      const current = totals.get(key) || { party, amount: 0 };
      current.amount += row.amount;
      totals.set(key, current);
    });
    return Array.from(totals.values())
      .sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0));
  }, [allPendingUdharRows]);

  function openPartyReminder() {
    const key = normalizeParty(selectedUdharParty);
    const invoice = invoices.find(b => normalizeParty(b.customer?.customerName || "Customer") === key);
    if (invoice) {
      setReminderRow({ kind: "bill", invoice, party: selectedUdharParty });
      return;
    }
    const entry = dailyBookEntries.find(e => normalizeParty(e.partyName || "Party") === key);
    if (entry) setReminderRow({ kind: "daily", entry, party: selectedUdharParty });
  }

  useEffect(() => {
    if (!isUdharMode || filteredInvoices.length === 0) return;
    if (!selectedInvoice || !filteredInvoices.some((invoice) => invoice.id === selectedInvoice.id)) {
      setSelectedInvoice(filteredInvoices[0]);
    }
  }, [filteredInvoices, isUdharMode, selectedInvoice]);

  const invoiceMessage = useMemo(() => {
    if (!selectedInvoice) return "";
    const itemLines = (selectedInvoice.invoiceItems || []).map((item, index) =>
      `${index + 1}. ${item.description || item.productInvoiceitem?.productName || "Item"} - Qty ${item.quantity || 0} x Rs. ${item.sellPrice || 0} = Rs. ${item.totalPrice || 0}`
    ).join("\n");

    return [
      "VAISHNAV MOTORS",
      `Bill No: ${selectedInvoice.invoiceNumber || "-"}`,
      `Date: ${formatDate(selectedInvoice.invoiceDate || selectedInvoice.createdDate)}`,
      `Customer: ${selectedInvoice.customer?.customerName || "-"}`,
      `Mobile: ${selectedInvoice.customer?.mobileNumber || "-"}`,
      "",
      itemLines,
      "",
      `Total: Rs. ${selectedInvoice.totalAmount || 0}/-`,
      `Paid: Rs. ${selectedInvoice.paidAmount || 0}/-`,
      `Balance: Rs. ${selectedInvoice.remainingAmount || 0}/-`
    ].join("\n");
  }, [selectedInvoice]);

  const handlePrint = () => {
    try {
      printInvoiceElement("old-bill-print-sheet", `${selectedInvoice?.invoiceNumber || "Vaishnav"} Premium Invoice`);
    } catch (error) {
      alert(error.message);
    }
  };

  const handleDownloadPdf = async () => {
    try {
      const pdf = await createInvoicePdf("old-bill-print-sheet");
      pdf.save(`${selectedInvoice?.invoiceNumber || "old-bill"}.pdf`);
    } catch (error) {
      alert(`PDF download nahi hua: ${error.message}`);
    }
  };

  const createOldInvoicePdfFile = async () => {
    const pdf = await createInvoicePdf("old-bill-print-sheet");
    const filename = `${selectedInvoice?.invoiceNumber || "old-bill"}.pdf`;
    return new File([pdf.output("blob")], filename, { type: "application/pdf" });
  };

  const handleWhatsAppSend = async () => {
    const cleanMobile = selectedInvoice?.customer?.mobileNumber?.replace(/\D/g, "") || "";
    const phone = cleanMobile.length === 10 ? `91${cleanMobile}` : cleanMobile;
    if (!phone) return alert("Is bill me customer mobile number nahi mila.");
    const whatsappText = `${invoiceMessage}\n\nPDF bill attached/share kiya gaya hai. Agar attach na dikhe to downloaded PDF manually attach kar dein.`;

    try {
      const pdfFile = await createOldInvoicePdfFile();
      if (navigator.canShare && navigator.canShare({ files: [pdfFile] }) && navigator.share) {
        await navigator.share({
          files: [pdfFile],
          title: `${selectedInvoice?.invoiceNumber || "Vaishnav"} Invoice PDF`,
          text: whatsappText
        });
        return;
      }

      const pdf = await createInvoicePdf("old-bill-print-sheet");
      pdf.save(pdfFile.name);
      window.open(`https://wa.me/${phone}?text=${encodeURIComponent(whatsappText)}`, "_blank", "noopener,noreferrer");
      alert("PDF download ho gaya. WhatsApp Web security ke wajah se desktop browser PDF auto-attach nahi karta; downloaded PDF ko chat me attach kar dein.");
    } catch (error) {
      window.open(`https://wa.me/${phone}?text=${encodeURIComponent(whatsappText)}`, "_blank", "noopener,noreferrer");
    }
  };

  const handleEditBill = (invoice) => {
    navigate(`/billing?invoiceId=${invoice.id}`, { state: { invoice } });
  };

  const handleDeleteBill = async (invoice) => {
    const confirmed = window.confirm(`Bill ${invoice.invoiceNumber || invoice.id} delete karna hai? Stock restore hoga aur daily-book income entry bhi remove hogi.`);
    if (!confirmed) return;

    try {
      const response = await fetch(`${API_BASE}/invoices/${invoice.id}`, { method: "DELETE" });
      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText || "Bill delete failed");
      }

      const nextInvoices = invoices.filter((item) => item.id !== invoice.id);
      setInvoices(nextInvoices);
      if (selectedInvoice?.id === invoice.id) setSelectedInvoice(nextInvoices[0] || null);
      await loadInvoices();
      alert("Bill delete ho gaya, stock aur daily book update ho gaya.");
    } catch (error) {
      alert(`Bill delete nahi hua: ${error.message}`);
    }
  };

  const openReturnPanel = (invoice) => {
    setSelectedInvoice(invoice);
    setShowReturnPanel(true);
    setReturnReason("");
    setReturnQuantities({});
  };

  const returnableQuantity = (item) => Math.max(0, Number(item.quantity || 0) - Number(item.returnedQuantity || 0));

  const handleReturnItems = async (invoice, fullReturn = false) => {
    const sourceItems = invoice.invoiceItems || [];
    const items = sourceItems
      .map((item) => ({
        invoiceItemId: item.id,
        quantity: fullReturn ? returnableQuantity(item) : Number(returnQuantities[item.id] || 0)
      }))
      .filter((item) => item.invoiceItemId && item.quantity > 0);

    if (items.length === 0) return alert("Return quantity select karo.");

    const confirmed = window.confirm(
      fullReturn
        ? `Bill ${invoice.invoiceNumber || invoice.id} full return/cancel karna hai? Linked products stock me wapas add honge.`
        : `Selected item return karna hai? Linked products stock me wapas add honge.`
    );
    if (!confirmed) return;

    try {
      const response = await fetch(`${API_BASE}/invoices/${invoice.id}/return-items`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: returnReason || (fullReturn ? "Full bill return/cancel" : "Customer returned selected item"),
          items
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText || "Return save failed");
      }

      const updatedInvoice = await response.json();
      setSelectedInvoice(updatedInvoice);
      setShowReturnPanel(false);
      setReturnQuantities({});
      setReturnReason("");
      await loadInvoices();
      alert("Return save ho gaya, stock wapas add ho gaya.");
    } catch (error) {
      alert(`Return save nahi hua: ${error.message}`);
    }
  };

  const openPaymentForm = (invoice) => {
    paymentRequestKeyRef.current = getPendingPaymentRequestKey(invoice.id) || createPaymentRequestKey();
    setPaymentFeedback(null);
    setSelectedInvoice(invoice);
    setPaymentForm({
      ...emptyPaymentForm(),
      amount: "",
      receivedFrom: invoice.customer?.customerName || ""
    });
    setPaymentChoice("custom");
    setShowPaymentForm(true);
    refreshPaymentHistory(invoice.id);
  };

  const finishRecordedPayment = (invoiceId, invoice) => {
    setSelectedInvoice(invoice);
    setShowPaymentForm(false);
    setPaymentFeedback({ type: "success", text: "Payment save ho gayi. Bill aur payment history refresh ho rahi hai." });
    paymentRequestKeyRef.current = null;
    clearPendingPaymentRequestKey(invoiceId);
    void refreshPaymentHistory(invoiceId);
    void loadInvoices({ silent: true });
    fetch(`${API_BASE}/invoices/${invoiceId}`)
      .then((response) => response.ok ? response.json() : null)
      .then((freshInvoice) => {
        if (freshInvoice) setSelectedInvoice((current) => current?.id === invoiceId ? freshInvoice : current);
      })
      .catch(() => {});
  };

  const findRecordedPayment = async (invoiceId, requestKey) => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(`${API_BASE}/invoices/${invoiceId}/payments`, { signal: controller.signal });
      if (!response.ok) return null;
      const rows = await response.json();
      const found = Array.isArray(rows) ? rows.find((payment) => payment.requestKey === requestKey) : null;
      if (Array.isArray(rows) && selectedInvoice?.id === invoiceId) setPaymentHistory(rows);
      return found || null;
    } catch {
      return null;
    } finally {
      window.clearTimeout(timeoutId);
    }
  };

  const handleSaveInvoicePayment = async (event) => {
    event.preventDefault();
    if (!selectedInvoice) return;
    if (!Number(paymentForm.amount) || Number(paymentForm.amount) <= 0) return alert("Payment amount 0 se zyada enter karein.");
    if (Number(paymentForm.amount) > Number(selectedInvoice.remainingAmount || 0) + 0.005) return alert("Amount remaining udhar se zyada nahi ho sakta.");
    if (!paymentRequestKeyRef.current) paymentRequestKeyRef.current = createPaymentRequestKey();
    const invoiceId = selectedInvoice.id;
    const requestKey = paymentRequestKeyRef.current;
    savePendingPaymentRequestKey(invoiceId, requestKey);
    setPaymentBusy(true);
    setPaymentFeedback(null);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 90000);
    try {
      const response = await fetch(`${API_BASE}/invoices/${invoiceId}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...paymentForm, amount: Number(paymentForm.amount), requestKey }),
        signal: controller.signal
      });
      if (!response.ok) {
        const errorText = await response.text();
        const error = new Error(errorText || "Payment save nahi hui");
        error.status = response.status;
        throw error;
      }
      const updatedInvoice = await response.json();
      finishRecordedPayment(invoiceId, updatedInvoice);
    } catch (error) {
      const recordedPayment = error.status >= 400 && error.status < 500
        ? null
        : await findRecordedPayment(invoiceId, requestKey);
      if (recordedPayment) {
        finishRecordedPayment(invoiceId, {
          ...selectedInvoice,
          paidAmount: Number(selectedInvoice.paidAmount || 0) + Number(recordedPayment.amount || 0),
          remainingAmount: Math.max(0, Number(selectedInvoice.remainingAmount || 0) - Number(recordedPayment.amount || 0))
        });
      } else if (error.name === "AbortError") {
        setPaymentFeedback({ type: "error", text: "Server se response nahi mila. Payment status verify nahi ho saka. Payment history refresh karein; zarurat par retry karein—same request key use hoga, isliye duplicate entry nahi banegi." });
      } else {
        setPaymentFeedback({ type: "error", text: `Payment save nahi hui: ${error.message}` });
      }
    } finally {
      window.clearTimeout(timeoutId);
      controller.abort();
      setPaymentBusy(false);
    }
  };

  const handleMarkDailyBookPaid = async (entry) => {
    const confirmed = window.confirm(`${entry.partyName || "Party"} ka Rs. ${entry.amount || 0} daily-book udhar paid mark karna hai?`);
    if (!confirmed) return;

    try {
      const response = await fetch(`${API_BASE}/daily-book/${entry.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...entry,
          paymentStatus: "paid",
          note: `${entry.note || ""} (Udhar paid)`
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText || "Daily book udhar update failed");
      }

      await loadInvoices();
      alert("Daily book udhar paid update ho gaya.");
    } catch (error) {
      alert(`Daily book udhar paid update nahi hua: ${error.message}`);
    }
  };

  const previewOldBillCleanup = async () => {
    setCleanupBusy(true);
    try {
      const response = await fetch(`${API_BASE}/invoices/cleanup-preview?years=${retentionYears}`);
      if (!response.ok) throw new Error(await response.text() || "Cleanup preview failed");
      setCleanupPreview(await response.json());
    } catch (error) {
      alert(`Storage preview nahi mila: ${error.message}`);
    } finally {
      setCleanupBusy(false);
    }
  };

  const cleanupOldPaidBills = async () => {
    if (!cleanupPreview) return alert("Pehle Check Old Bills dabao.");
    if (Number(cleanupPreview.eligiblePaidBills || 0) === 0) return alert("Delete karne layak old paid bill nahi hai.");

    const confirmation = window.prompt(
      `${cleanupPreview.cutoffDate} se purane ${cleanupPreview.eligiblePaidBills} paid bills permanently delete honge.\n` +
      `${cleanupPreview.protectedUnpaidBills} udhar bills safe rahenge.\n\nConfirm karne ke liye DELETE OLD BILLS type karo.`
    );
    if (confirmation !== "DELETE OLD BILLS") return;

    setCleanupBusy(true);
    try {
      const params = new URLSearchParams({
        years: String(retentionYears),
        confirmation
      });
      const response = await fetch(`${API_BASE}/invoices/cleanup-old?${params}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await response.text() || "Cleanup failed");
      const result = await response.json();
      setCleanupPreview(null);
      await loadInvoices();
      alert(
        `${result.deletedBills} bills aur ${result.deletedBillItems} items delete hue. ` +
        `${result.protectedUnpaidBills} udhar bills safe hain. Stock change nahi hua.`
      );
    } catch (error) {
      alert(`Old bill cleanup nahi hua: ${error.message}`);
    } finally {
      setCleanupBusy(false);
    }
  };

  return (
    <div style={pageStyle}>
      {partyPayment && <PartyPayment party={partyPayment} invoices={invoices} onClose={() => setPartyPayment("")} onSaved={() => {
        setPartyPayment("");
        setPaymentRevision(n => n + 1);
        setPaymentFeedback({ type: "success", text: "Customer payment bill-wise save ho gayi." });
        void loadInvoices({ silent: true });
      }} />}
      {reminderRow && <DueReminder row={reminderRow} pendingInvoices={invoices} pendingDailyEntries={dailyBookEntries} onClose={() => setReminderRow(null)} />}
      <style>{`
        @page { size: A4 portrait; margin: 7mm; }
        @media print {
          ${invoiceInkPrintStyles}
          .no-print { display: none !important; }
          html, body, #root { width: 196mm !important; min-height: 283mm !important; margin: 0 !important; padding: 0 !important; background: #fff !important; }
          .app-sidebar { display: none !important; }
          .app-shell, .app-content { display: block !important; width: 196mm !important; margin: 0 !important; padding: 0 !important; }
          body * { visibility: hidden !important; }
          #old-bill-print-sheet, #old-bill-print-sheet * { visibility: visible !important; }
          #old-bill-print-sheet {
            position: fixed !important;
            inset: 0 auto auto 0 !important;
            width: 196mm !important;
            min-height: 283mm !important;
            margin: 0 !important;
            padding: 10mm !important;
            box-sizing: border-box !important;
            border: 1mm double #0f2963 !important;
            border-radius: 2mm !important;
            box-shadow: inset 0 0 0 .4mm #c49a45 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #old-bill-print-sheet table, #old-bill-print-sheet tr { page-break-inside: avoid !important; }
        }
      `}</style>

      <div className="no-print" style={panelStyle}>
        <div style={headerRow}>
            <div>
            <h1 style={titleStyle}>{isUdharMode ? "Udhar Pending Bills" : "Old Bills"}</h1>
            <div style={subText}>Purane bills search karke print, PDF, WhatsApp resend ya udhar paid update karo.</div>
          </div>
          <button onClick={loadInvoices} style={secondaryBtn}>{loading ? "Loading..." : "Refresh"}</button>
        </div>

        <div style={searchRow}>
          <select value={searchBy} onChange={(e) => setSearchBy(e.target.value)} style={inputStyle}>
            <option value="all">Search All</option>
            <option value="billNo">Bill No</option>
            <option value="customer">Customer Name</option>
            <option value="mobile">Mobile No</option>
            <option value="vehicle">Vehicle No</option>
            <option value="date">Date</option>
            <option value="amount">Amount</option>
            <option value="item">Product / Service</option>
          </select>
          <input
            placeholder="Search..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ ...inputStyle, minWidth: "340px" }}
          />
          <span style={countText}>
            {filteredInvoices.length} bill found
            {isUdharMode ? ` + ${filteredDailyBookUdhar.length} daily-book udhar` : ""}
          </span>
        </div>

        {searchParams.get("udhar") !== "1" && (
          <PaymentReview />
        )}

        {searchParams.get("udhar") !== "1" && (
          <section style={storagePanel}>
            <div style={sectionHeaderRow}>
              <div>
                <h2 style={storageTitle}>Bill Storage & Old Data Cleanup</h2>
                <div style={subText}>Udhar bills cleanup me kabhi delete nahi honge. Cleanup se current stock bhi change nahi hoga.</div>
              </div>
              <div style={storageActions}>
                <select
                  value={retentionYears}
                  onChange={(event) => {
                    setRetentionYears(Number(event.target.value));
                    setCleanupPreview(null);
                  }}
                  style={inputStyle}
                >
                  <option value={2}>2 saal purane</option>
                  <option value={3}>3 saal purane</option>
                  <option value={5}>5 saal purane</option>
                </select>
                <button type="button" onClick={previewOldBillCleanup} disabled={cleanupBusy} style={secondaryBtn}>
                  {cleanupBusy ? "Checking..." : "Check Old Bills"}
                </button>
              </div>
            </div>

            <div style={storageGrid}>
              <StorageMetric label="Saved Bills" value={storageStats?.invoiceCount ?? invoices.length} />
              <StorageMetric label="Bill Items" value={storageStats?.invoiceItemCount ?? invoices.reduce((sum, invoice) => sum + (invoice.invoiceItems?.length || 0), 0)} />
              <StorageMetric label="Whole Database Used" value={storageStats ? formatBytes(storageStats.databaseUsedBytes) : "Checking..."} />
              <StorageMetric label="Bills Table Used" value={storageStats ? formatBytes(storageStats.billTablesUsedBytes) : "Checking..."} />
              <StorageMetric
                label="Estimated Bills More"
                value={storageStats?.estimatedAdditionalBills == null ? "Quota unknown" : Number(storageStats.estimatedAdditionalBills).toLocaleString("en-IN")}
              />
            </div>

            {storageStats && (
              <div style={storageNote}>
                Oldest bill: {formatDate(storageStats.oldestInvoiceDate)} · Latest bill: {formatDate(storageStats.newestInvoiceDate)}.
                {" "}{storageStats.note}
              </div>
            )}

            {cleanupPreview && (
              <div style={cleanupResult}>
                <strong>{cleanupPreview.cutoffDate}</strong> se purane{" "}
                <strong>{cleanupPreview.eligiblePaidBills} paid bills</strong> delete ho sakte hain.{" "}
                <strong>{cleanupPreview.protectedUnpaidBills} udhar bills protected</strong> hain.
                <button type="button" onClick={cleanupOldPaidBills} disabled={cleanupBusy} style={dangerBtn}>
                  Permanently Delete Old Paid Bills
                </button>
              </div>
            )}
          </section>
        )}

        {isUdharMode && (
          <div style={allUdharPanel}>
            <div style={sectionHeaderRow}>
              <h2 style={sectionTitle}>{selectedUdharParty ? `${selectedUdharParty} Pending Udhar` : "All Pending Udhar"}</h2>
              <strong style={totalDueText}>Total Due: Rs. {allUdharRows.reduce((sum, row) => sum + row.amount, 0)}</strong>
            </div>
            <div style={partyPillRow}>
              <button type="button" onClick={() => navigate("/old-bills?udhar=1")} style={!selectedUdharParty ? activePartyPill : partyPill}>
                All: Rs. {allPendingUdharRows.reduce((sum, row) => sum + row.amount, 0)}
              </button>
              {udharPartyTotals.map((item) => (
                <button
                  key={item.party}
                  type="button"
                  onClick={() => navigate(`/old-bills?udhar=1&party=${encodeURIComponent(item.party)}`)}
                  style={normalizeParty(item.party) === normalizeParty(selectedUdharParty) ? activePartyPill : partyPill}
                >
                  {item.party}: Rs. {item.amount}
                </button>
              ))}
            </div>
            {selectedUdharParty && (
              <div style={cardActionRow}>
                <button type="button" onClick={() => setPartyPayment(selectedUdharParty)} style={miniPaidBtn}>Receive customer payment</button>
                <button type="button" onClick={openPartyReminder} style={miniPaidBtn}>Send combined reminder · {selectedUdharParty}</button>
              </div>
            )}
            {selectedUdharParty && <PartyPaymentHistory party={selectedUdharParty} revision={paymentRevision} />}
            <table style={miniTable}>
              <thead>
                <tr>
                  <th style={miniTh}>Party</th>
                  <th style={miniTh}>Type</th>
                  <th style={miniTh}>Date</th>
                  <th style={miniTh}>Source</th>
                  <th style={miniTh}>Note</th>
                  <th style={miniTh}>Due</th>
                  <th style={miniTh}>Action</th>
                </tr>
              </thead>
              <tbody>
                {allUdharRows.map((row) => (
                  <tr key={row.id}>
                    <td style={miniTd}>{row.party}</td>
                    <td style={miniTd}>{row.type}</td>
                    <td style={miniTd}>{row.date}</td>
                    <td style={miniTd}>{row.source}</td>
                    <td style={miniTd}>{row.note}</td>
                    <td style={miniAmountTd}>Rs. {row.amount}</td>
                    <td style={miniTd}>
                      <button type="button" onClick={() => row.kind === "bill" ? setSelectedInvoice(row.invoice) : navigate("/daily-book")} style={miniEditBtn}>View</button>
                      <button type="button" onClick={() => row.kind === "bill" ? openPaymentForm(row.invoice) : handleMarkDailyBookPaid(row.entry)} style={miniPaidBtn}>Paid</button>
                      <button type="button" onClick={() => setReminderRow(row)} style={miniEditBtn}>WhatsApp Reminder</button>
                    </td>
                  </tr>
                ))}
                {allUdharRows.length === 0 && (
                  <tr><td style={emptyMiniTd} colSpan="7">Koi pending udhar nahi hai.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <div style={resultGrid}>
          {filteredInvoices.map((invoice) => (
            <div
              key={invoice.id}
              onClick={() => setSelectedInvoice(invoice)}
              style={selectedInvoice?.id === invoice.id ? selectedCardStyle : billCardStyle}
            >
              <strong>{invoice.invoiceNumber || `Bill ${invoice.id}`}</strong>
              <span>{invoice.customer?.customerName || "Customer"}</span>
              <span>{invoice.customer?.mobileNumber || "-"}</span>
              <span>{formatDate(invoice.invoiceDate || invoice.createdDate)} | Rs. {invoice.totalAmount || 0}</span>
              {Number(invoice.remainingAmount || 0) > 0 && <span style={udharBadge}>Udhar Rs. {invoice.remainingAmount || 0}</span>}
              {invoice.invoiceStatus && invoice.invoiceStatus !== "ACTIVE" && <span style={returnBadge}>{formatReturnStatus(invoice.invoiceStatus)}</span>}
              <div style={cardActionRow}>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    handleEditBill(invoice);
                  }}
                  style={miniEditBtn}
                >
                  Edit
                </button>
                {Number(invoice.remainingAmount || 0) > 0 && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      openPaymentForm(invoice);
                    }}
                    style={miniPaidBtn}
                  >
                    Paid
                  </button>
                )}
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    handleDeleteBill(invoice);
                  }}
                  style={miniDeleteBtn}
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    openReturnPanel(invoice);
                  }}
                  style={miniReturnBtn}
                >
                  Return
                </button>
              </div>
            </div>
          ))}
        </div>

        {selectedInvoice && (
          <div style={actionRow}>
            <button onClick={() => handleEditBill(selectedInvoice)} style={primaryBtn}>Edit Bill</button>
            <button onClick={handlePrint} style={primaryBtn}>Print</button>
            <button onClick={handleDownloadPdf} style={secondaryBtn}>Download PDF</button>
            <button onClick={handleWhatsAppSend} style={whatsAppBtn}>WhatsApp Send</button>
            {Number(selectedInvoice.remainingAmount || 0) > 0 && <>
              <button onClick={() => openPaymentForm(selectedInvoice)} style={paidBtn}>Paid</button>
            </>}
            <button onClick={() => openReturnPanel(selectedInvoice)} style={returnBtn}>Return / Cancel Items</button>
            <button onClick={() => handleDeleteBill(selectedInvoice)} style={dangerBtn}>Delete Bill</button>
          </div>
        )}

        {selectedInvoice && (
          <section style={paymentHistoryPanel}>
            <div style={sectionHeaderRow}>
              <div>
                <h2 style={storageTitle}>Payment History · Bill {selectedInvoice.invoiceNumber || selectedInvoice.id}</h2>
                <div style={subText}>Paid Rs. {Number(selectedInvoice.paidAmount || 0).toFixed(2)} · Balance Rs. {Number(selectedInvoice.remainingAmount || 0).toFixed(2)}</div>
              </div>
              {Number(selectedInvoice.remainingAmount || 0) > 0 && <button type="button" onClick={() => openPaymentForm(selectedInvoice)} style={paidBtn}>Paid</button>}
            </div>
            {showPaymentForm && (
              <form ref={paymentFormRef} onSubmit={handleSaveInvoicePayment} style={paymentFormStyle}>
                <h3 style={{ margin: "0 0 12px", color: "#0f2963" }}>Record amount received</h3>
                {paymentBusy && <div role="status" style={paymentWaitStyle}>{paymentWaitSeconds > 15 ? `Server response ka wait ho raha hai (${paymentWaitSeconds}s). Request safe hai; duplicate payment nahi banegi.` : "Payment save ho rahi hai…"}</div>}
                <div style={paymentChoiceRow}>
                  <button type="button" onClick={() => { setPaymentChoice("full"); setPaymentForm({ ...paymentForm, amount: String(Number(selectedInvoice.remainingAmount || 0)) }); }} style={paymentChoice === "full" ? activePaymentChoice : secondaryBtn}>Full Balance · Rs. {Number(selectedInvoice.remainingAmount || 0).toFixed(2)}</button>
                  <button type="button" onClick={() => { setPaymentChoice("custom"); setPaymentForm({ ...paymentForm, amount: "" }); }} style={paymentChoice === "custom" ? activePaymentChoice : secondaryBtn}>Custom Amount</button>
                </div>
                <div style={paymentFormGrid}>
                  <label>Amount received<input required type="number" min="0.01" step="0.01" max={Number(selectedInvoice.remainingAmount || 0)} value={paymentForm.amount} onChange={(event) => setPaymentForm({ ...paymentForm, amount: event.target.value })} style={inputStyle} /></label>
                  <label>Date<input required type="date" value={paymentForm.paymentDate} onChange={(event) => setPaymentForm({ ...paymentForm, paymentDate: event.target.value })} style={inputStyle} /></label>
                  <label>Mode<select value={paymentForm.paymentMethod} onChange={(event) => setPaymentForm({ ...paymentForm, paymentMethod: event.target.value })} style={inputStyle}><option>Cash</option><option>UPI</option><option>Bank Transfer</option><option>Cheque</option><option>Other</option></select></label>
                  <label>Kisne jama kiya?<input required value={paymentForm.receivedFrom} onChange={(event) => setPaymentForm({ ...paymentForm, receivedFrom: event.target.value })} placeholder="Customer / person name" style={inputStyle} /></label>
                  <label>Payment kisne li?<input value={paymentForm.receivedBy} onChange={(event) => setPaymentForm({ ...paymentForm, receivedBy: event.target.value })} placeholder="Staff / owner name (optional)" style={inputStyle} /></label>
                  <label>Note<input value={paymentForm.note} onChange={(event) => setPaymentForm({ ...paymentForm, note: event.target.value })} placeholder="Optional note" style={inputStyle} /></label>
                </div>
                <div style={cardActionRow}>
                  <button type="submit" disabled={paymentBusy} style={paidBtn}>{paymentBusy ? "Saving..." : "Save Payment"}</button>
                  <button type="button" disabled={paymentBusy} onClick={() => setShowPaymentForm(false)} style={secondaryBtn}>Cancel</button>
                </div>
              </form>
            )}
            {paymentFeedback && <div role="status" style={paymentFeedback.type === "error" ? paymentErrorStyle : paymentSuccessStyle}>{paymentFeedback.text}</div>}
            <PaymentHistoryTable invoice={selectedInvoice} payments={paymentHistory} />
          </section>
        )}

        {selectedInvoice && showReturnPanel && (
          <div style={returnPanel}>
            <div style={sectionHeaderRow}>
              <h2 style={returnTitle}>Return / Cancel Items</h2>
              <button type="button" onClick={() => setShowReturnPanel(false)} style={secondaryBtn}>Close</button>
            </div>
            <textarea
              placeholder="Return reason / note"
              value={returnReason}
              onChange={(event) => setReturnReason(event.target.value)}
              style={returnReasonInput}
            />
            <table style={miniTable}>
              <thead>
                <tr>
                  <th style={miniTh}>Item</th>
                  <th style={miniTh}>Sold</th>
                  <th style={miniTh}>Already Returned</th>
                  <th style={miniTh}>Return Now</th>
                  <th style={miniTh}>Stock</th>
                </tr>
              </thead>
              <tbody>
                {(selectedInvoice.invoiceItems || []).map((item) => {
                  const maxReturn = returnableQuantity(item);
                  return (
                    <tr key={item.id}>
                      <td style={miniTd}>{item.description || item.productInvoiceitem?.productName || "Item"}</td>
                      <td style={miniTd}>{item.quantity || 0}</td>
                      <td style={miniTd}>{item.returnedQuantity || 0}</td>
                      <td style={miniTd}>
                        <input
                          type="number"
                          min="0"
                          max={maxReturn}
                          value={returnQuantities[item.id] || ""}
                          disabled={maxReturn <= 0}
                          onChange={(event) => {
                            const value = Math.min(maxReturn, Math.max(0, Number(event.target.value || 0)));
                            setReturnQuantities({ ...returnQuantities, [item.id]: value || "" });
                          }}
                          style={smallNumberInput}
                        />
                      </td>
                      <td style={miniTd}>{item.productInvoiceitem ? "Stock me add hoga" : "Manual item, stock link nahi"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div style={cardActionRow}>
              <button type="button" onClick={() => handleReturnItems(selectedInvoice, false)} style={returnBtn}>Save Selected Return</button>
              <button type="button" onClick={() => handleReturnItems(selectedInvoice, true)} style={dangerBtn}>Full Bill Return / Cancel</button>
            </div>
          </div>
        )}
      </div>

      {selectedInvoice ? (
        <div id="old-bill-print-sheet" style={sheetStyle}>
          <div style={sheetHeader}>
            <div>
              <div style={brandTitle}>VAISHNAV MOTORS</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={billTitle}>INVOICE</div>
              <div><strong>Bill No:</strong> {selectedInvoice.invoiceNumber}</div>
            <div><strong>Date:</strong> {formatDate(selectedInvoice.invoiceDate || selectedInvoice.createdDate)}</div>
              {selectedInvoice.invoiceStatus && selectedInvoice.invoiceStatus !== "ACTIVE" && (
                <div style={returnStatusText}><strong>Status:</strong> {formatReturnStatus(selectedInvoice.invoiceStatus)}</div>
              )}
            </div>
          </div>

          <div style={metaGrid}>
            <div><strong>Customer:</strong> {selectedInvoice.customer?.customerName || "-"}</div>
            <div><strong>Mobile:</strong> {selectedInvoice.customer?.mobileNumber || "-"}</div>
            <div><strong>Vehicle:</strong> {selectedInvoice.vehicleNumber || "-"}</div>
          </div>

          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={thStyle}>S.No</th>
                <th style={thStyle}>Description</th>
                <th style={thStyle}>Qty</th>
                <th style={thStyle}>Rate</th>
                <th style={thStyle}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {(selectedInvoice.invoiceItems || []).map((item, index) => (
                <tr key={item.id || index}>
                  <td style={tdStyle}>{index + 1}</td>
                  <td style={tdStyle}>
                    {item.description || item.productInvoiceitem?.productName || "Item"}
                    {item.productInvoiceitem && <div style={identityText}>{productIdentity(item.productInvoiceitem)}</div>}
                    {Number(item.returnedQuantity || 0) > 0 && (
                      <div style={returnedText}>Returned: {item.returnedQuantity} {item.returnNote ? `| ${item.returnNote}` : ""}</div>
                    )}
                  </td>
                  <td style={tdStyle}>{item.quantity || 0}</td>
                  <td style={tdStyle}>Rs. {item.sellPrice || 0}</td>
                  <td style={tdStyle}>Rs. {item.totalPrice || 0}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div data-print-total style={totalBlock}>
            <div>Total: Rs. {selectedInvoice.totalAmount || 0}/-</div>
            <div>Paid: Rs. {selectedInvoice.paidAmount || 0}/-</div>
            <div>Balance: Rs. {selectedInvoice.remainingAmount || 0}/-</div>
          </div>

          <div style={{ marginTop: 18, pageBreakInside: "avoid" }}>
            <h3 style={{ margin: "0 0 8px", color: "#0f2963" }}>Payment History</h3>
            <PaymentHistoryTable invoice={selectedInvoice} payments={paymentHistory} printMode />
          </div>

          <div style={footerRow}>
            <div>Thank you for choosing Vaishnav.</div>
            <div>Authorised Signature</div>
          </div>
        </div>
      ) : (
        <div style={emptyState}>No bill selected.</div>
      )}
    </div>
  );
}

function PaymentHistoryTable({ invoice, payments, printMode = false }) {
  const recordedTotal = payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const earlierUnitemized = Math.max(0, Number(invoice.paidAmount || 0) - recordedTotal);
  const table = printMode ? { width: "100%", borderCollapse: "collapse", fontSize: 11 } : miniTable;
  const th = printMode ? { padding: 6, border: "1px solid #cbd5e1", background: "#eff6ff", textAlign: "left" } : miniTh;
  const td = printMode ? { padding: 6, border: "1px solid #cbd5e1" } : miniTd;

  return (
    <table style={table}>
      <thead><tr><th style={th}>Date</th><th style={th}>Jama kiya</th><th style={th}>Amount</th><th style={th}>Mode</th><th style={th}>Received by / Note</th></tr></thead>
      <tbody>
        {earlierUnitemized > 0.005 && <tr><td style={td}>Purani entry</td><td style={td}>Naam/date pehle save nahi the</td><td style={td}>Rs. {earlierUnitemized.toFixed(2)}</td><td style={td}>-</td><td style={td}>Existing paid balance</td></tr>}
        {payments.map((payment) => <tr key={payment.id}>
          <td style={td}>{formatDate(payment.paymentDate)}</td>
          <td style={td}>{payment.receivedFrom || "-"}</td>
          <td style={td}>Rs. {Number(payment.amount || 0).toFixed(2)}</td>
          <td style={td}>{payment.paymentMethod || "-"}</td>
          <td style={td}>{[payment.receivedBy, payment.note].filter(Boolean).join(" · ") || "-"}</td>
        </tr>)}
        {!payments.length && earlierUnitemized <= 0.005 && <tr><td style={td} colSpan="5">Abhi tak payment record nahi hai.</td></tr>}
      </tbody>
    </table>
  );
}

function uniqueInvoicesByNumber(invoiceList) {
  const unique = new Map();
  invoiceList.forEach((invoice) => {
    const key = invoice?.invoiceNumber ? String(invoice.invoiceNumber).trim().toLowerCase() : `id-${invoice?.id}`;
    const current = unique.get(key);
    if (!current || Number(invoice?.id || 0) >= Number(current?.id || 0)) unique.set(key, invoice);
  });
  return Array.from(unique.values()).sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
}

function formatDate(value) {
  return value ? String(value).slice(0, 10) : "-";
}

function emptyPaymentForm() {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return { amount: "", paymentDate: now.toISOString().slice(0, 10), paymentMethod: "Cash", receivedFrom: "", receivedBy: "", note: "" };
}

function createPaymentRequestKey() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `pay-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
}

function pendingPaymentStorageKey(invoiceId) {
  return `vaishnav_pending_payment_${invoiceId}`;
}

function getPendingPaymentRequestKey(invoiceId) {
  try { return window.sessionStorage.getItem(pendingPaymentStorageKey(invoiceId)); } catch { return null; }
}

function savePendingPaymentRequestKey(invoiceId, requestKey) {
  try { window.sessionStorage.setItem(pendingPaymentStorageKey(invoiceId), requestKey); } catch { /* session storage can be disabled */ }
}

function clearPendingPaymentRequestKey(invoiceId) {
  try { window.sessionStorage.removeItem(pendingPaymentStorageKey(invoiceId)); } catch { /* session storage can be disabled */ }
}

function normalizeParty(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function formatBytes(value) {
  const bytes = Number(value || 0);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function StorageMetric({ label, value }) {
  return (
    <div style={storageMetric}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function productIdentity(product) {
  return [
    product.make,
    product.model,
    product.serialNumber ? `SR ${product.serialNumber}` : "",
    product.barcode ? `Barcode ${product.barcode}` : "",
    product.id ? `ID ${product.id}` : ""
  ].filter(Boolean).join(" | ");
}

function formatReturnStatus(status) {
  if (status === "CANCELLED_RETURNED") return "Returned / Cancelled";
  if (status === "PARTIAL_RETURN") return "Partial Return";
  return status || "Active";
}

const pageStyle = { padding: "30px", background: "#f1f5f9", minHeight: "100vh" };
const panelStyle = { background: "white", padding: "18px", borderRadius: "10px", boxShadow: "0 4px 10px rgba(0,0,0,0.08)", marginBottom: "18px" };
const headerRow = { display: "flex", justifyContent: "space-between", gap: "15px", alignItems: "center" };
const titleStyle = { margin: 0, color: "#0f172a" };
const subText = { color: "#64748b", marginTop: "4px" };
const searchRow = { display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center", marginTop: "18px" };
const inputStyle = { padding: "11px", border: "1px solid #cbd5e1", borderRadius: "6px", fontSize: "14px" };
const countText = { color: "#475569", fontWeight: "bold" };
const storagePanel = { marginTop: "18px", padding: "16px", border: "1px solid #bfdbfe", borderRadius: "9px", background: "#eff6ff" };
const storageTitle = { margin: 0, color: "#0f2963", fontSize: "18px" };
const storageActions = { display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" };
const storageGrid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: "9px", marginTop: "14px" };
const storageMetric = { display: "flex", flexDirection: "column", gap: "5px", padding: "11px", borderRadius: "7px", background: "#ffffff", color: "#475569", border: "1px solid #dbeafe" };
const storageNote = { marginTop: "10px", color: "#475569", fontSize: "13px" };
const cleanupResult = { marginTop: "12px", padding: "12px", border: "1px solid #fca5a5", borderRadius: "7px", background: "#fff7ed", color: "#7f1d1d", display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" };
const resultGrid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "10px", marginTop: "16px" };
const billCardStyle = { textAlign: "left", padding: "12px", border: "1px solid #cbd5e1", borderRadius: "8px", background: "#f8fafc", cursor: "pointer", display: "flex", flexDirection: "column", gap: "4px", color: "#0f172a" };
const selectedCardStyle = { ...billCardStyle, border: "2px solid #0f2963", background: "#eef2ff" };
const sectionTitle = { margin: "0 0 10px", color: "#991b1b", fontSize: "18px" };
const allUdharPanel = { marginTop: "18px", padding: "14px", border: "1px solid #fca5a5", borderRadius: "8px", background: "#fff7ed", overflowX: "auto" };
const sectionHeaderRow = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" };
const totalDueText = { color: "#991b1b", fontSize: "16px" };
const partyPillRow = { display: "flex", gap: "8px", flexWrap: "wrap", margin: "8px 0 12px" };
const partyPill = { border: "1px solid #fca5a5", background: "#ffffff", color: "#991b1b", borderRadius: "999px", padding: "7px 10px", fontWeight: "900", cursor: "pointer" };
const activePartyPill = { ...partyPill, background: "#991b1b", color: "#ffffff" };
const miniTable = { width: "100%", borderCollapse: "collapse", background: "#ffffff", borderRadius: "8px", overflow: "hidden" };
const miniTh = { textAlign: "left", padding: "10px", background: "#991b1b", color: "#ffffff", fontSize: "12px", whiteSpace: "nowrap" };
const miniTd = { padding: "10px", borderBottom: "1px solid #fee2e2", color: "#334155", fontSize: "13px", verticalAlign: "top" };
const miniAmountTd = { ...miniTd, color: "#991b1b", fontWeight: "900", whiteSpace: "nowrap" };
const emptyMiniTd = { ...miniTd, textAlign: "center", color: "#94a3b8" };
const cardActionRow = { display: "flex", gap: "7px", marginTop: "8px", flexWrap: "wrap" };
const actionRow = { display: "flex", gap: "10px", marginTop: "16px", flexWrap: "wrap" };
const primaryBtn = { padding: "10px 16px", background: "#0f2963", color: "white", border: "none", borderRadius: "6px", fontWeight: "bold", cursor: "pointer" };
const secondaryBtn = { padding: "10px 16px", background: "white", color: "#0f2963", border: "1px solid #0f2963", borderRadius: "6px", fontWeight: "bold", cursor: "pointer" };
const whatsAppBtn = { padding: "10px 16px", background: "#128c7e", color: "white", border: "none", borderRadius: "6px", fontWeight: "bold", cursor: "pointer" };
const dangerBtn = { padding: "10px 16px", background: "#dc2626", color: "white", border: "none", borderRadius: "6px", fontWeight: "bold", cursor: "pointer" };
const miniEditBtn = { padding: "7px 10px", background: "#0f2963", color: "white", border: "none", borderRadius: "5px", fontWeight: "bold", cursor: "pointer", fontSize: "12px" };
const miniDeleteBtn = { padding: "7px 10px", background: "#dc2626", color: "white", border: "none", borderRadius: "5px", fontWeight: "bold", cursor: "pointer", fontSize: "12px" };
const miniPaidBtn = { padding: "7px 10px", background: "#128c7e", color: "white", border: "none", borderRadius: "5px", fontWeight: "bold", cursor: "pointer", fontSize: "12px" };
const miniReturnBtn = { padding: "7px 10px", background: "#9c742a", color: "white", border: "none", borderRadius: "5px", fontWeight: "bold", cursor: "pointer", fontSize: "12px" };
const paidBtn = { padding: "10px 16px", background: "#128c7e", color: "white", border: "none", borderRadius: "6px", fontWeight: "bold", cursor: "pointer" };
const paymentHistoryPanel = { background: "#fff", border: "1px solid #bfdbfe", borderRadius: 10, padding: 16, margin: "16px 0", boxShadow: "0 3px 10px rgba(15,41,99,.06)" };
const paymentFormStyle = { background: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: 8, padding: 14, margin: "14px 0" };
const paymentFormGrid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10, alignItems: "end", marginBottom: 12 };
const paymentChoiceRow = { display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 };
const paymentWaitStyle = { marginBottom: 12, padding: 10, borderRadius: 6, background: "#eff6ff", color: "#1e3a8a", fontWeight: 700 };
const paymentSuccessStyle = { margin: "12px 0", padding: 10, borderRadius: 6, background: "#dcfce7", color: "#166534", fontWeight: 700 };
const paymentErrorStyle = { margin: "12px 0", padding: 10, borderRadius: 6, background: "#fee2e2", color: "#991b1b", fontWeight: 700 };
const activePaymentChoice = { ...secondaryBtn, color: "#fff", background: "#0f2963" };
const returnBtn = { padding: "10px 16px", background: "#9c742a", color: "white", border: "none", borderRadius: "6px", fontWeight: "bold", cursor: "pointer" };
const udharBadge = { display: "inline-block", width: "fit-content", background: "#fee2e2", color: "#991b1b", border: "1px solid #fecaca", borderRadius: "999px", padding: "4px 8px", fontSize: "12px", fontWeight: "900" };
const returnBadge = { display: "inline-block", width: "fit-content", background: "#fef3c7", color: "#92400e", border: "1px solid #fcd34d", borderRadius: "999px", padding: "4px 8px", fontSize: "12px", fontWeight: "900" };
const returnPanel = { marginTop: "16px", padding: "14px", border: "1px solid #fcd34d", borderRadius: "8px", background: "#fffbeb", overflowX: "auto" };
const returnTitle = { margin: "0 0 10px", color: "#92400e", fontSize: "18px" };
const returnReasonInput = { ...inputStyle, width: "100%", minHeight: "54px", boxSizing: "border-box", marginBottom: "12px", fontFamily: "Arial, sans-serif" };
const smallNumberInput = { ...inputStyle, width: "95px", minWidth: "95px", padding: "8px" };
const returnStatusText = { color: "#92400e", fontWeight: "900", marginTop: "4px" };
const returnedText = { fontSize: "12px", color: "#92400e", marginTop: "5px", fontWeight: "900" };
const sheetStyle = { width: "210mm", minHeight: "297mm", background: "white", margin: "0 auto", padding: "16mm", boxSizing: "border-box", border: "1.5px solid #0f2963", outline: "4px double #c49a45", outlineOffset: "-8px", boxShadow: "0 8px 24px rgba(0,0,0,0.08)", color: "#0f172a" };
const sheetHeader = { display: "flex", justifyContent: "space-between", borderBottom: "3px solid #0f2963", paddingBottom: "14px", marginBottom: "18px" };
const brandTitle = { color: "#0f2963", fontSize: "32px", fontWeight: "900", letterSpacing: "1px", whiteSpace: "nowrap" };
const billTitle = { color: "#0f2963", fontSize: "28px", fontWeight: "900" };
const metaGrid = { display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "10px", marginBottom: "18px" };
const tableStyle = { width: "100%", borderCollapse: "collapse" };
const thStyle = { textAlign: "left", padding: "10px", background: "#0f2963", color: "white", border: "1px solid #0f2963" };
const tdStyle = { padding: "10px", border: "1px solid #cbd5e1", verticalAlign: "top" };
const identityText = { fontSize: "11px", color: "#64748b", marginTop: "4px", fontWeight: "bold" };
const totalBlock = { marginLeft: "auto", marginTop: "18px", width: "260px", background: "#f8fafc", border: "1px solid #cbd5e1", padding: "12px", display: "flex", flexDirection: "column", gap: "6px", fontWeight: "bold" };
const footerRow = { display: "flex", justifyContent: "space-between", marginTop: "60px", fontWeight: "bold" };
const emptyState = { background: "white", padding: "30px", textAlign: "center", borderRadius: "10px", color: "#64748b" };

export default OldBills;
