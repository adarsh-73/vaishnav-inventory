package com.vaishnav.Inventory.repository;

import com.vaishnav.Inventory.entity.InvoicePayment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface InvoicePaymentRepository extends JpaRepository<InvoicePayment, Long> {
    List<InvoicePayment> findByInvoiceIdOrderByPaymentDateAscIdAsc(Long invoiceId);

    Optional<InvoicePayment> findByRequestKey(String requestKey);

    @Query("select coalesce(sum(p.amount), 0) from InvoicePayment p where p.invoice.id = :invoiceId")
    Double sumAmountByInvoiceId(@Param("invoiceId") Long invoiceId);

    interface PaymentSum {
        Long getInvoiceId();
        Double getAmount();
    }

    @Query("select p.invoice.id as invoiceId, sum(p.amount) as amount from InvoicePayment p where p.invoice.id in :ids group by p.invoice.id")
    List<PaymentSum> sumsForInvoices(@Param("ids") List<Long> ids);
}
