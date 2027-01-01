// Draw the reminder and its internal destinations as PDF vectors. The document
// contains the bill data and never needs a network request when opened.
export function createOfflineReminderPdf(jsPDF, { party, bills, total, upi, qr }) {
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const brown = [57, 32, 20], gold = [244, 212, 140], cream = [245, 233, 211];
  const fill = (color, x, y, w, h) => {
    pdf.setFillColor(...color);
    pdf.rect(x, y, w, h, "F");
  };
  // Standard PDF fonts do not contain every Indian script. Render only
  // those text lines as small images using the device's installed fonts.
  const needsDeviceFont = value => /[^\x20-\x7e]/.test(String(value));
  const imageText = (value, x, baseline, width, size, color, bold, align) => {
    const canvas = document.createElement("canvas");
    const scale = 5, mmPerPoint = 25.4 / 72;
    const fontPx = size * mmPerPoint * scale;
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(fontPx * 1.7);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Text rendering unavailable");
    ctx.fillStyle = "rgb(" + color.join(",") + ")";
    ctx.font = (bold ? "bold " : "") + fontPx + "px sans-serif";
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    const measured = ctx.measureText(value).width;
    if (measured > canvas.width - 4) {
      ctx.font = (bold ? "bold " : "") + fontPx * (canvas.width - 4) / measured + "px sans-serif";
    }
    const base = fontPx * 1.15;
    ctx.fillText(value, align === "center" ? canvas.width / 2 : 2, base);
    pdf.addImage(canvas.toDataURL("image/png"), "PNG", x, baseline - base / scale,
      width, canvas.height / scale, undefined, "FAST");
  };
  const centered = (text, y, size, color = gold, bold = false, maxWidth = 175) => {
    if (needsDeviceFont(text)) {
      imageText(String(text), (210 - maxWidth) / 2, y, maxWidth, size, color, bold, "center");
      return;
    }
    pdf.setTextColor(...color);
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size);
    const value = String(text);
    const width = pdf.getTextWidth(value);
    if (width > maxWidth) pdf.setFontSize(size * maxWidth / width);
    pdf.text(value, 105, y, { align: "center" });
  };
  fill(cream, 0, 0, 210, 297);
  // Small vector bands retain the warm brown background.
  for (let i = 0; i < 24; i++) {
    const t = i / 23;
    fill([Math.round(57 + 55*t), Math.round(32 + 37*t), Math.round(20 + 11*t)],
      10, 10 + i * 157.7 / 24, 190, 157.7 / 24 + 0.1);
  }
  pdf.setDrawColor(213, 173, 99); pdf.setLineWidth(0.5);
  pdf.rect(14, 14, 182, 149);
  centered("VAISHNAV MOTORS", 28, 21, gold, true);
  centered("PAYMENT REMINDER - " + party, 38, 11);
  centered("Total pending", 52, 15, [255, 244, 220]);
  centered("Rs. " + total.toLocaleString("en-IN"), 68, 30, gold, true);
  centered("Click here for details", 80, 13);
  pdf.line(82, 82, 128, 82);
  // The QR component emits horizontal runs of unit squares.
  const view = qr.viewBox.baseVal;
  const size = 51.3, left = 78, top = 85;
  fill([255, 255, 255], 76, 83, 55.3, 55.3);
  for (const path of qr.querySelectorAll("path")) {
    if (path.getAttribute("fill") !== "#000000" && path.getAttribute("fill") !== "black") continue;
    const d = path.getAttribute("d") || "";
    const runs = /M([\d.]+)[ ,]+([\d.]+)\s*h([\d.]+)v1H[\d.]+z/g;
    let match;
    while ((match = runs.exec(d))) {
      const scale = size / view.width;
      fill([0, 0, 0], left + (Number(match[1]) - view.x)*scale,
        top + (Number(match[2]) - view.y)*scale, Number(match[3])*scale, scale);
    }
  }
  centered("Scan to pay", 149, 14, gold, true);
  centered(upi, 158, 11);
  pdf.link(18, 64, 174, 21, { pageNumber: 2, magFactor: "Fit" });
  pdf.addPage();
  fill(cream, 0, 0, 210, 297);
  fill(brown, 13, 90, 184, 110);
  centered("VAISHNAV MOTORS", 111, 20, gold, true);
  centered("Open bill details?", 135, 17, gold, true);
  centered(party, 147, 13);
  fill([213, 173, 99], 38, 160, 63, 20);
  fill([213, 173, 99], 109, 160, 63, 20);
  pdf.setTextColor(...brown); pdf.setFont("helvetica", "bold"); pdf.setFontSize(15);
  pdf.text("Yes, open", 69.5, 173, { align: "center" });
  pdf.text("Back", 140.5, 173, { align: "center" });
  pdf.link(12, 151, 91, 39, { pageNumber: 3, magFactor: "Fit" });
  pdf.link(107, 151, 91, 39, { pageNumber: 1, magFactor: "Fit" });
  pdf.addPage();
  let y = 40;
  const heading = () => {
    fill(brown, 0, 0, 210, 28);
    centered("VAISHNAV MOTORS", 17, 17, gold, true);
    pdf.setTextColor(66, 39, 23); pdf.setFontSize(11); y = 40;
  };
  const line = (value, bold = false) => {
    if (needsDeviceFont(value)) {
      if (y > 270) { pdf.addPage(); heading(); }
      imageText(String(value), 17, y, 176, 11, [66, 39, 23], bold, "left");
      y += 6;
      return;
    }
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    const parts = pdf.splitTextToSize(String(value || "-"), 176);
    for (const part of parts) {
      if (y > 270) { pdf.addPage(); heading(); }
      pdf.text(part, 17, y); y += 6;
    }
  };
  heading();
  line("Customer: " + party, true);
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
  return pdf.output("blob");
}
