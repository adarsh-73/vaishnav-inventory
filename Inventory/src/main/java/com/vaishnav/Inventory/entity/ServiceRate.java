package com.vaishnav.Inventory.entity;

import jakarta.persistence.*;
import lombok.Data;

@Entity
@Data
public class ServiceRate {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private String name;
    private String vehicle;
    private Double price;
}
