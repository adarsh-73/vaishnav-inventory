package com.vaishnav.Inventory.Controller;

import com.vaishnav.Inventory.entity.ServiceRate;
import com.vaishnav.Inventory.repository.ServiceRateRepository;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.util.List;

@RestController
@RequestMapping("/service-rates")
@CrossOrigin(originPatterns = "*")
public class ServiceRateController {
    private final ServiceRateRepository repository;
    public ServiceRateController(ServiceRateRepository repository) { this.repository = repository; }

    @GetMapping
    public List<ServiceRate> list() { return repository.findAll(); }

    @PostMapping
    public ServiceRate create(@RequestBody ServiceRate input) {
        ServiceRate rate = new ServiceRate();
        copy(input, rate);
        return repository.save(rate);
    }

    @PutMapping("/{id}")
    public ServiceRate update(@PathVariable Long id, @RequestBody ServiceRate input) {
        ServiceRate rate = repository.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        copy(input, rate);
        return repository.save(rate);
    }

    @DeleteMapping("/{id}")
    public void delete(@PathVariable Long id) { repository.deleteById(id); }

    private void copy(ServiceRate input, ServiceRate rate) {
        if (input.getName() == null || input.getName().isBlank() || input.getPrice() == null || !Double.isFinite(input.getPrice()) || input.getPrice() < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Name and valid price required");
        }
        rate.setName(input.getName().trim());
        rate.setVehicle(input.getVehicle());
        rate.setPrice(input.getPrice());
    }
}
