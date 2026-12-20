import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { todayDate } from "../utils/storage";
import { API_BASE } from "../utils/api";
import { createInvoicePdf } from "../utils/invoicePdf";
import { FaCarSide } from "react-icons/fa";

function Quotation() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [quotations, setQuotations] = useState([]);
  const [items, setItems] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [editingItemId, setEditingItemId] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [signature, setSignature] = useState(() => {
    try { return localStorage.getItem("vaishnavQuotationSignature") || ""; } catch { return ""; }
  });
  const signatureCanvasRef = useRef(null);
  const signatureDrawingRef = useRef(false);
  const [itemForm, setItemForm] = useState({ desc: "", qty: "", rate: "" });
  const [form, setForm] = useState({ quotationNumber: `Q-${Date.now().toString().slice(-5)}`, quotationDate: todayDate(), customerName: "", mobileNumber: "", vehicleNumber: "", note: "Quotation valid for 7 days." });

  const loadQuotations = async () => {
    const response = await fetch(`${API_BASE}/quotations`);
    if (!response.ok) throw new Error(`Quotations load nahi hue (${response.status})`);
    const data = await response.json();
    setQuotations(Array.isArray(data) ? data : []);
  };

  useEffect(() => {
    loadQuotations().catch((error) => console.error(error));
  }, []);

  useEffect(() => {
    const desc = searchParams.get("desc");
    const rate = searchParams.get("rate");
    if (!desc || !rate) return;
    setItemForm({
      desc,
      qty: searchParams.get("qty") || "1",
      rate
    });
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  const totalAmount = useMemo(() => items.reduce((sum, item) => sum + item.qty * item.rate, 0), [items]);

  const addItem = (event) => {
    event.preventDefault();
    if (!itemForm.desc || !itemForm.qty || !itemForm.rate) return;
    const nextItem = { id: editingItemId || Date.now(), desc: itemForm.desc, qty: Number(itemForm.qty), rate: Number(itemForm.rate) };
    setItems(editingItemId ? items.map((item) => item.id === editingItemId ? nextItem : item) : [...items, nextItem]);
    setEditingItemId(null);
    setItemForm({ desc: "", qty: "", rate: "" });
  };

  const saveQuotation = async () => {
    if (!form.customerName || items.length === 0) return alert("Customer aur item add karo.");
    if (isSaving) return;
    setIsSaving(true);
    try {
      const response = await fetch(editingId ? `${API_BASE}/quotations/${editingId}` : `${API_BASE}/quotations`, {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, itemsJson: JSON.stringify(items), totalAmount, signatureData: signature || null })
      });
      if (!response.ok) {
        const details = await response.text();
        throw new Error(details || `Server ne save reject kiya (${response.status})`);
      }
      const saved = await response.json();
      if (saved?.id) setEditingId(saved.id);
      await loadQuotations();
      alert(editingId ? "Quotation update ho gaya." : "Quotation database me save ho gaya.");
    } catch (error) {
      alert(`Quotation save nahi hua: ${error.message}. Internet/backend connection check karke dobara try karein.`);
    } finally {
      setIsSaving(false);
    }
  };

  const startSignature = (event) => {
    const canvas = signatureCanvasRef.current;
    if (!canvas) return;
    signatureDrawingRef.current = true;
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext("2d");
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo((event.clientX - rect.left) * canvas.width / rect.width, (event.clientY - rect.top) * canvas.height / rect.height);
    canvas.setPointerCapture(event.pointerId);
  };

  const drawSignature = (event) => {
    if (!signatureDrawingRef.current) return;
    const canvas = signatureCanvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext("2d");
    ctx.lineTo((event.clientX - rect.left) * canvas.width / rect.width, (event.clientY - rect.top) * canvas.height / rect.height);
    ctx.stroke();
  };

  const finishSignature = () => {
    if (!signatureDrawingRef.current) return;
    signatureDrawingRef.current = false;
    const image = signatureCanvasRef.current?.toDataURL("image/png") || "";
    setSignature(image);
    try { localStorage.setItem("vaishnavQuotationSignature", image); } catch { alert("Signature is browser me save nahi ho paya."); }
  };

  const clearSignature = () => {
    const canvas = signatureCanvasRef.current;
    if (canvas) canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
    setSignature("");
    try { localStorage.removeItem("vaishnavQuotationSignature"); } catch { /* storage may be unavailable */ }
  };

  const createQuotationPdfFile = async () => {
    const pdf = await createInvoicePdf("quotation-print-sheet");
    const filename = `${form.quotationNumber || "quotation"}.pdf`;
    return new File([pdf.output("blob")], filename, { type: "application/pdf" });
  };

  const downloadQuotationPdf = (pdfFile) => {
    const downloadUrl = URL.createObjectURL(pdfFile);
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = pdfFile.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
  };

  const handleDownloadPdf = async () => {
    try {
      downloadQuotationPdf(await createQuotationPdfFile());
    } catch (error) {
      alert(`Quotation PDF nahi bana: ${error.message}`);
    }
  };

  const sendWhatsApp = async () => {
    const cleanMobile = String(form.mobileNumber || "").replace(/\D/g, "");
    if (!cleanMobile) return alert("WhatsApp bhejne ke liye customer ka mobile number bharein.");
    const phone = cleanMobile.length === 10 ? `91${cleanMobile}` : cleanMobile;
    const itemLines = items.map((item, index) => `${index + 1}. ${item.desc} - Qty ${item.qty} x Rs. ${item.rate} = Rs. ${item.qty * item.rate}`).join("\n");
    const message = ["VAISHNAV MOTORS", `Quotation: ${form.quotationNumber}`, `Date: ${form.quotationDate}`, `Customer: ${form.customerName}`, `Vehicle: ${form.vehicleNumber || "-"}`, "", itemLines, "", `Total: Rs. ${totalAmount}/-`, form.note || ""].filter(Boolean).join("\n");
    const whatsappUrl = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;

    try {
      const pdfFile = await createQuotationPdfFile();
      if (navigator.canShare?.({ files: [pdfFile] }) && navigator.share) {
        await navigator.share({ files: [pdfFile], title: `${form.quotationNumber} Quotation PDF`, text: message });
        return;
      }
      downloadQuotationPdf(pdfFile);
      window.open(whatsappUrl, "_blank", "noopener,noreferrer");
      alert("Quotation PDF download ho gaya. WhatsApp chat me PDF attach karke bhejein.");
    } catch (error) {
      alert(`Quotation PDF nahi bana: ${error.message}`);
    }
  };

  const loadQuotation = (quotation) => {
    setEditingId(quotation.id);
    setForm({
      quotationNumber: quotation.quotationNumber,
      quotationDate: quotation.quotationDate,
      customerName: quotation.customerName || "",
      mobileNumber: quotation.mobileNumber || "",
      vehicleNumber: quotation.vehicleNumber || "",
      note: quotation.note || ""
    });
    if (quotation.signatureData) {
      setSignature(quotation.signatureData);
      try { localStorage.setItem("vaishnavQuotationSignature", quotation.signatureData); } catch { /* storage may be unavailable */ }
    }
    try {
      setItems(JSON.parse(quotation.itemsJson || "[]"));
    } catch {
      setItems([]);
    }
  };

  const newQuotation = () => {
    setEditingId(null);
    setEditingItemId(null);
    setItems([]);
    setItemForm({ desc: "", qty: "", rate: "" });
    setForm({ quotationNumber: `Q-${Date.now().toString().slice(-5)}`, quotationDate: todayDate(), customerName: "", mobileNumber: "", vehicleNumber: "", note: "Quotation valid for 7 days." });
  };

  const deleteQuotation = async (quotation) => {
    if (!quotation?.id) return;
    const confirmed = window.confirm(`Quotation ${quotation.quotationNumber || quotation.id} delete karna hai?`);
    if (!confirmed) return;

    const response = await fetch(`${API_BASE}/quotations/${quotation.id}`, { method: "DELETE" });
    if (!response.ok) return alert("Quotation delete nahi hua.");

    if (editingId === quotation.id) newQuotation();
    await loadQuotations();
    alert("Quotation delete ho gaya.");
  };

  return (
    <div style={pageStyle}>
      <style>{`@media print { .no-print { display: none !important; } body { background: #fff !important; } }`}</style>
      <div className="no-print" style={panelStyle}>
        <h1 style={titleStyle}>Quotation</h1>
        <input placeholder="Customer Name" value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} style={inputStyle} />
        <input placeholder="Mobile No" value={form.mobileNumber} onChange={(e) => setForm({ ...form, mobileNumber: e.target.value })} style={inputStyle} />
        <input placeholder="Vehicle No" value={form.vehicleNumber} onChange={(e) => setForm({ ...form, vehicleNumber: e.target.value })} style={inputStyle} />
        <input placeholder="Quotation No" value={form.quotationNumber} onChange={(e) => setForm({ ...form, quotationNumber: e.target.value })} style={inputStyle} />
        <input type="date" value={form.quotationDate} onChange={(e) => setForm({ ...form, quotationDate: e.target.value })} style={inputStyle} />
        <form onSubmit={addItem}>
          <input placeholder="Description" value={itemForm.desc} onChange={(e) => setItemForm({ ...itemForm, desc: e.target.value })} style={inputStyle} />
          <input type="number" placeholder="Qty" value={itemForm.qty} onChange={(e) => setItemForm({ ...itemForm, qty: e.target.value })} style={inputStyle} />
          <input type="number" placeholder="Rate" value={itemForm.rate} onChange={(e) => setItemForm({ ...itemForm, rate: e.target.value })} style={inputStyle} />
          <button style={primaryBtn}>{editingItemId ? "Update Item" : "Add Item"}</button>
        </form>
        <button onClick={saveQuotation} disabled={isSaving} style={{ ...primaryBtn, opacity: isSaving ? 0.65 : 1 }}>{isSaving ? "Saving..." : editingId ? "Update Quotation" : "Save Quotation"}</button>
        <button onClick={newQuotation} style={secondaryBtn}>New</button>
        <button onClick={handleDownloadPdf} style={secondaryBtn}>Download PDF</button>
        <button onClick={() => window.print()} style={secondaryBtn}>Print</button>
        <button onClick={sendWhatsApp} style={whatsAppBtn}>WhatsApp Send</button>
        <div style={signaturePanel}>
          <strong>Apna signature yahan draw karein (touch ya mouse). Ye isi browser me save rahega:</strong>
          <canvas ref={signatureCanvasRef} width="500" height="120" aria-label="Draw signature" style={signatureCanvas} onPointerDown={startSignature} onPointerMove={drawSignature} onPointerUp={finishSignature} onPointerCancel={finishSignature} />
          <button type="button" onClick={clearSignature} style={secondaryBtn}>Clear Signature</button>
          <span style={{ color: signature ? "#15803d" : "#64748b", marginLeft: 8 }}>{signature ? "Signature saved" : "Signature add nahi kiya"}</span>
        </div>
        {editingId && <button onClick={() => deleteQuotation({ id: editingId, quotationNumber: form.quotationNumber })} style={dangerBtn}>Delete This Quotation</button>}
        {quotations.length > 0 && (
          <div style={historyBox}>
            {quotations.slice(0, 8).map((q) => (
              <div key={q.id} style={historyItem}>
                <button onClick={() => loadQuotation(q)} style={secondaryBtn}>{q.quotationNumber} - {q.customerName}</button>
                <button onClick={() => deleteQuotation(q)} style={dangerBtn}>Delete</button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div id="quotation-print-sheet" style={quoteSheet}>
        <div style={quoteHeader}>
          <div style={brandLockup}><div style={logoMark}><FaCarSide /></div><div><h1 style={{ margin: 0, color: "#0f2963", letterSpacing: "1px", fontSize: "28px", whiteSpace: "nowrap" }}>VAISHNAV MOTORS</h1><div style={goldText}>Premium wash, polish and accessories</div></div></div>
          <div style={{ textAlign: "right" }}><h2 style={quoteTitle}>QUOTATION</h2><div>No: {form.quotationNumber}</div><div>Date: {form.quotationDate}</div></div>
        </div>
        <div style={metaGrid}><div><strong>Customer:</strong> {form.customerName}</div><div><strong>Mobile:</strong> {form.mobileNumber}</div><div><strong>Vehicle:</strong> {form.vehicleNumber}</div></div>
        <table style={tableStyle}><thead><tr><th style={thStyle}>S.No</th><th style={thStyle}>Description</th><th style={thStyle}>Qty</th><th style={thStyle}>Rate</th><th style={thStyle}>Amount</th></tr></thead>
          <tbody>{items.map((item, index) => <tr key={item.id}><td style={tdStyle}>{index + 1}</td><td style={tdStyle}>{item.desc}<span className="no-print" style={itemActions}><button onClick={() => { setEditingItemId(item.id); setItemForm({ desc: item.desc, qty: item.qty, rate: item.rate }); }} style={miniBtn}>Edit</button><button onClick={() => setItems(items.filter((row) => row.id !== item.id))} style={miniDangerBtn}>Delete</button></span></td><td style={tdStyle}>{item.qty}</td><td style={tdStyle}>Rs. {item.rate}</td><td style={tdStyle}>Rs. {item.qty * item.rate}</td></tr>)}</tbody>
        </table>
        <div style={totalBox}>Total: Rs. {totalAmount}/-</div>
        <p style={noteStyle}>{form.note}</p>
        <div style={{ textAlign: "right", marginTop: "45px", minHeight: 90 }}>
          {signature && <img src={signature} alt="Authorised signature" style={{ display: "block", width: 180, height: 72, objectFit: "contain", marginLeft: "auto" }} />}
          <div>Authorised Signature</div>
        </div>
      </div>
    </div>
  );
}

const pageStyle = { padding: "30px", background: "#f1f5f9", minHeight: "100vh" };
const titleStyle = { margin: "0 0 15px", color: "#0f172a" };
const panelStyle = { background: "white", padding: "18px", borderRadius: "10px", boxShadow: "0 4px 10px rgba(0,0,0,0.08)", marginBottom: "18px" };
const inputStyle = { padding: "11px", marginRight: "10px", marginBottom: "10px", border: "1px solid #cbd5e1", borderRadius: "6px", minWidth: "170px" };
const primaryBtn = { padding: "11px 18px", background: "#0f2963", color: "white", border: "none", borderRadius: "6px", fontWeight: "bold", cursor: "pointer", marginRight: "8px" };
const secondaryBtn = { padding: "10px 14px", background: "#ffffff", color: "#0f2963", border: "1px solid #0f2963", borderRadius: "6px", fontWeight: "bold", cursor: "pointer", marginRight: "8px" };
const dangerBtn = { padding: "10px 14px", background: "#dc2626", color: "#ffffff", border: "1px solid #dc2626", borderRadius: "6px", fontWeight: "bold", cursor: "pointer", marginRight: "8px" };
const historyBox = { marginTop: "12px", display: "flex", gap: "8px", flexWrap: "wrap" };
const historyItem = { display: "flex", gap: "6px", alignItems: "center", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: "8px", padding: "5px" };
const quoteSheet = { background: "#fff", width: "210mm", minHeight: "280mm", margin: "0 auto", padding: "15mm", boxSizing: "border-box", boxShadow: "0 6px 18px rgba(0,0,0,0.08)", borderTop: "8px solid #071635" };
const quoteHeader = { display: "flex", justifyContent: "space-between", borderBottom: "3px solid #0f2963", paddingBottom: "14px", marginBottom: "18px", alignItems: "center" };
const brandLockup = { display: "flex", alignItems: "center", gap: "14px" };
const logoMark = { width: "58px", height: "58px", borderRadius: "50%", background: "linear-gradient(135deg, #071635, #0f2963)", color: "#f9d989", border: "3px solid #c49a45", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "Georgia, serif", fontSize: "34px", fontWeight: "900" };
const goldText = { color: "#9c742a", fontSize: "12px", marginTop: "4px", fontWeight: "bold" };
const quoteTitle = { margin: "0 0 8px", color: "#0f2963", letterSpacing: "1px" };
const metaGrid = { display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "10px", marginBottom: "18px", background: "#f8fafc", border: "1px solid #cbd5e1", padding: "12px" };
const tableStyle = { width: "100%", borderCollapse: "collapse" };
const thStyle = { textAlign: "left", padding: "10px", background: "#0f2963", color: "white", border: "1px solid #0f2963" };
const tdStyle = { padding: "10px", border: "1px solid #cbd5e1" };
const totalBox = { marginLeft: "auto", marginTop: "14px", width: "220px", background: "#0f2963", color: "white", padding: "12px", fontWeight: "bold", textAlign: "center" };
const noteStyle = { marginTop: "18px", color: "#334155", fontWeight: "bold" };
const itemActions = { float: "right", display: "inline-flex", gap: "6px" };
const miniBtn = { border: "1px solid #0f2963", background: "#fff", color: "#0f2963", borderRadius: "4px", cursor: "pointer" };
const miniDangerBtn = { border: "none", background: "#dc2626", color: "#fff", borderRadius: "4px", cursor: "pointer" };
const whatsAppBtn = { ...primaryBtn, background: "#128c7e" };
const signaturePanel = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 12, padding: 12, background: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: 8 };
const signatureCanvas = { display: "block", width: "min(100%, 500px)", height: 120, background: "#fff", border: "1px dashed #94a3b8", borderRadius: 6, touchAction: "none", cursor: "crosshair" };

export default Quotation;
