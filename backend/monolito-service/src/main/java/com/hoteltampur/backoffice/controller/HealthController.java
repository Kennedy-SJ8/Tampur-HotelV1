package com.hoteltampur.backoffice.controller;

import com.hoteltampur.reservas.service.DecolectaService;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.ZonedDateTime;
import java.time.ZoneId;
import java.util.Map;

@RestController
@RequestMapping("/api")
@CrossOrigin(origins = "*")
public class HealthController {

    private static final ZoneId ZONA_LIMA = ZoneId.of("America/Lima");
    private final DecolectaService decolectaService;

    public HealthController(DecolectaService decolectaService) {
        this.decolectaService = decolectaService;
    }

    @GetMapping("/health")
    public Map<String, Object> health() {
        return Map.of(
                "status", "UP",
                "service", "hoteltampur-monolito",
                "zonaHoraria", "America/Lima",
                "horaLima", ZonedDateTime.now(ZONA_LIMA).toString(),
                "decolectaActivo", decolectaService.estaConfigurado()
        );
    }
}
