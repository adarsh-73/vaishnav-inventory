package com.vaishnav.Inventory.entity;

import jakarta.persistence.*;
import lombok.Data;

@Entity
@Data
public class PaymentStatement {
    @Id
    @Column(length = 36)
    private String id;
    @Lob
    @Column(nullable = false)
    private String contents;
}
