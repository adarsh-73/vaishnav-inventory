import React, { useEffect, useMemo, useState } from "react";
import { apiRequest } from "../utils/api";

const money = (value) => `₹${Number(value || 0).toLocaleString("en-IN")}`;

export default function RateList() {
  const [products, setProducts] = useState([]);
  const [rates, setRates] = useState([]);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", vehicle: "Car", price: "" });
  const [editing, setEditing] = useState(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("Loading products...");
  const load = async () => {
    setStatus("Loading products...");
    try {
      const [data, serviceRates] = await Promise.all([apiRequest("/products"), apiRequest("/service-rates")]);
      setProducts(Array.isArray(data) ? data : []);
      setRates(Array.isArray(serviceRates) ? serviceRates : []);
      setStatus("");
    } catch { setStatus("Rates load nahi hue. Refresh dabakar dobara try karein."); }
  };
  useEffect(() => { load(); }, []);
  const submit = async (event) => {
    event.preventDefault();
    if (saving || !form.name.trim() || form.price === "" || !Number.isFinite(Number(form.price)) || Number(form.price) < 0) return;
    setSaving(true);
    try {
      const row = await apiRequest(editing === null ? "/service-rates" : `/service-rates/${editing}`, {
        method: editing === null ? "POST" : "PUT", body: JSON.stringify({ ...form, price: Number(form.price) })
      });
      setRates((current) => editing === null ? [...current, row] : current.map((r) => r.id === editing ? row : r));
      setForm({ name: "", vehicle: "Car", price: "" }); setEditing(null); setStatus("");
    } catch { setStatus("Rate save confirm nahi hua. Refresh karke check karein."); }
    finally { setSaving(false); }
  };
  const remove = async (id) => {
    if (!window.confirm("Ye service rate hata dein?")) return;
    try {
      await apiRequest(`/service-rates/${id}`, { method: "DELETE" });
      setRates((current) => current.filter((r) => r.id !== id));
      if (editing === id) { setEditing(null); setForm({ name: "", vehicle: "Car", price: "" }); }
    } catch { setStatus("Rate remove nahi hua. Refresh karke check karein."); }
  };
  const rows = useMemo(() => {
    const all = [
      ...rates.map((r) => ({ ...r, kind: "service" })),
      ...products.map((p) => ({ id: p.id, name: p.productName, vehicle: p.model || p.make || "", price: p.sellPrice, kind: "product" }))
    ];
    const q = query.trim().toLowerCase();
    return all.filter((r) => `${r.name} ${r.vehicle} ${r.kind}`.toLowerCase().includes(q));
  }, [rates, products, query]);
  return <div style={{ padding: 20, color: "#0f2963" }}>
    <h1>Quick Rate List</h1>
    <p>Products ke sell prices automatic aate hain. Washing aur polish ke rates yahan add karein. Service rates sab devices par milenge.</p>
    <form onSubmit={submit} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 18 }}>
      <input required placeholder="Service name, jaise Foam Wash" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      <select value={form.vehicle} onChange={(e) => setForm({ ...form, vehicle: e.target.value })}>{["Bike", "Car", "SUV", "Pickup", "All vehicles"].map((v) => <option key={v}>{v}</option>)}</select>
      <input required type="number" min="0" step="0.01" placeholder="Rate ₹" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
      <button disabled={saving}>{saving ? "Saving..." : editing === null ? "Add Rate" : "Save Rate"}</button>
      {editing !== null && <button type="button" onClick={() => { setEditing(null); setForm({ name: "", vehicle: "Car", price: "" }); }}>Cancel</button>}
    </form>
    <div style={{ display: "flex", gap: 8, marginBottom: 12 }}><input placeholder="Product / service search" value={query} onChange={(e) => setQuery(e.target.value)} /><button type="button" onClick={load}>Refresh Products</button></div>
    {status && <p>{status}</p>}
    <table className="table"><thead><tr><th>Name</th><th>Vehicle</th><th>Type</th><th>Sell Rate</th><th>Action</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={`${r.kind}-${r.id}`}><td>{r.name}</td><td>{r.vehicle || "-"}</td><td>{r.kind === "service" ? "Service" : "Product"}</td><td>{money(r.price)}</td><td>{r.kind === "service" && <>
        <button type="button" onClick={() => { setEditing(r.id); setForm({ name: r.name, vehicle: r.vehicle, price: String(r.price) }); }}>Edit</button>{" "}
        <button type="button" onClick={() => remove(r.id)}>Remove</button>
      </>}</td></tr>)}</tbody></table>
  </div>;
}
