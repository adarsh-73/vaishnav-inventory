package com.vaishnav.Inventory.repository;

import com.vaishnav.Inventory.entity.PaymentStatement;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PaymentStatementRepository extends JpaRepository<PaymentStatement, String> {}
