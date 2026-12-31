package com.vaishnav.Inventory.Controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.vaishnav.Inventory.entity.PaymentStatement;
import com.vaishnav.Inventory.repository.PaymentStatementRepository;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/payment-statements")
@CrossOrigin(originPatterns = "*")
public class PaymentStatementController {
    private final PaymentStatementRepository repository;
    public PaymentStatementController(PaymentStatementRepository repository) { this.repository = repository; }

    @PostMapping
    public Map<String, String> create(@RequestBody JsonNode data) {
        String contents = data.toString();
        if (!data.path("bills").isArray() || contents.length() > 100000)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid statement");
        PaymentStatement statement = new PaymentStatement();
        statement.setId(UUID.randomUUID().toString());
        statement.setContents(contents);
        repository.save(statement);
        return Map.of("id", statement.getId());
    }

    @GetMapping("/{id}")
    public ResponseEntity<String> get(@PathVariable String id) {
        var statement = repository.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).body(statement.getContents());
    }
}
