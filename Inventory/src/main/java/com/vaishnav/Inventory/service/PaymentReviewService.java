package com.vaishnav.Inventory.service;

import com.vaishnav.Inventory.entity.Invoice;
import com.vaishnav.Inventory.entity.InvoicePayment;
import com.vaishnav.Inventory.repository.DailyBookEntryRepository;
import com.vaishnav.Inventory.repository.InvoicePaymentRepository;
import com.vaishnav.Inventory.repository.InvoiceRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.Locale;
import com.vaishnav.Inventory.entity.DailyBookEntry;

@Service
public class PaymentReviewService {
    private final InvoiceRepository invoices;
    private final InvoicePaymentRepository payments;
    private final DailyBookEntryRepository entries;

    public PaymentReviewService(InvoiceRepository invoices, InvoicePaymentRepository payments, DailyBookEntryRepository entries) {
        this.invoices = invoices;
        this.payments = payments;
        this.entries = entries;
    }

    public record Row(Long id, String invoiceNumber, String customerName, java.time.LocalDateTime invoiceDate,
                      Double total, Double paid, Double remaining, Double recorded, String dailyStatus, String issue) {}
    public record Page(List<Row> rows, int page, int totalPages) {}
    public record Correction(Double paidAmount, Double expectedPaid, Double expectedRemaining, String reason) {}

    @Transactional(readOnly = true)
    public Page review(int page) {
        var batch = invoices.paymentReviewPage(PageRequest.of(Math.max(0, page), 100));
        var ids = batch.getContent().stream().map(InvoiceRepository.PaymentReviewRow::getId).toList();
        Map<Long, Double> sums = ids.isEmpty() ? Map.of() : payments.sumsForInvoices(ids).stream()
                .collect(Collectors.toMap(InvoicePaymentRepository.PaymentSum::getInvoiceId, InvoicePaymentRepository.PaymentSum::getAmount));
        var notes = batch.getContent().stream().flatMap(i -> mirrorNotes(i.getInvoiceNumber()).stream()).distinct().toList();
        var mirrors = notes.isEmpty() ? List.<DailyBookEntry>of() : entries.findInvoiceMirrors(notes);
        List<Row> rows = batch.getContent().stream().map(i -> {
            Double total = i.getTotalAmount(), paid = i.getPaidAmount(), remaining = i.getRemainingAmount();
            Double recorded = sums.get(i.getId());
            String issue = null;
            if (total == null || paid == null || remaining == null) issue = "Missing balance";
            else if (total < 0 || paid < 0 || remaining < 0 || Math.abs(total - paid - remaining) > 0.01)
                issue = "Balance mismatch";
            else if (recorded != null && Math.abs(recorded - paid) > 0.01) issue = "Payment history differs";
            var matches = mirrors.stream().filter(e -> mirrorNotes(i.getInvoiceNumber()).contains(e.getNote().toLowerCase(Locale.ROOT))).toList();
            String status = matches.size() == 1 ? matches.get(0).getPaymentStatus() : null;
            if (issue == null && remaining != null && status != null && !status.equalsIgnoreCase(remaining > 0 ? "udhar" : "paid"))
                issue = "Daily Book status differs";
            return new Row(i.getId(), i.getInvoiceNumber(), i.getCustomerName(), i.getInvoiceDate(), total, paid, remaining, recorded, status, issue);
        }).toList();
        return new Page(rows, batch.getNumber(), batch.getTotalPages());
    }

    @Transactional
    public void correct(Long id, Correction request) {
        Invoice invoice = invoices.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Bill not found"));
        if (request == null || request.paidAmount() == null || !Double.isFinite(request.paidAmount()) || request.paidAmount() < 0
                || request.reason() == null || request.reason().isBlank())
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Paid amount and reason required");
        if (!java.util.Objects.equals(invoice.getPaidAmount(), request.expectedPaid()) ||
                !java.util.Objects.equals(invoice.getRemainingAmount(), request.expectedRemaining()))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Bill changed. Refresh and review again.");
        double total = invoice.getTotalAmount() == null ? -1 : invoice.getTotalAmount();
        double paid = Math.round(request.paidAmount() * 100.0) / 100.0;
        if (paid > total || total < 0) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid paid amount");
        double recorded = payments.sumAmountByInvoiceId(id);
        double adjustment = Math.round((paid - recorded) * 100.0) / 100.0;
        if (Math.abs(adjustment) >= 0.01) {
            InvoicePayment correction = new InvoicePayment();
            correction.setInvoice(invoice);
            correction.setAmount(adjustment);
            correction.setPaymentDate(LocalDate.now(ZoneId.of("Asia/Kolkata")));
            correction.setPaymentMethod("Adjustment");
            correction.setNote("Payment review: " + request.reason().trim());
            payments.save(correction);
        }
        invoice.setPaidAmount(paid);
        invoice.setRemainingAmount(Math.max(0, Math.round((total - paid) * 100.0) / 100.0));
        invoices.save(invoice);
        var notes = mirrorNotes(invoice.getInvoiceNumber());
        if (!notes.isEmpty()) {
            var matches = entries.findInvoiceMirrors(notes);
            if (matches.size() == 1) {
                var entry = matches.get(0);
                entry.setPaymentStatus(invoice.getRemainingAmount() > 0 ? "udhar" : "paid");
                entries.save(entry);
            }
        }
    }

    private List<String> mirrorNotes(String number) {
        if (number == null || number.isBlank()) return List.of();
        String normalized = number.toLowerCase(Locale.ROOT);
        return List.of("invoice " + normalized, "edited invoice " + normalized);
    }
}
