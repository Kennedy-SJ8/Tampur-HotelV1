package com.hoteltampur.reservas.controller;

import com.hoteltampur.reservas.service.DecolectaService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/decolecta")
@CrossOrigin(origins = "*", methods = {RequestMethod.GET, RequestMethod.OPTIONS}, allowedHeaders = "*")
public class DecolectaController {

    private final DecolectaService decolectaService;

    public DecolectaController(DecolectaService decolectaService) {
        this.decolectaService = decolectaService;
    }

    @GetMapping("/consultar")
    public ResponseEntity<?> consultar(@RequestParam(required = false) String documento,
                                       @RequestParam(required = false) String numero,
                                       @RequestParam(required = false) String tipo,
                                       HttpServletRequest request) {
        String doc = (documento != null && !documento.isBlank()) ? documento : numero;
        return ejecutarConsulta(doc, tipo, request);
    }

    @GetMapping("/dni/{numero}")
    public ResponseEntity<?> consultarDni(@PathVariable String numero, HttpServletRequest request) {
        return ejecutarConsulta(numero, "DNI", request);
    }

    @GetMapping("/ruc/{numero}")
    public ResponseEntity<?> consultarRuc(@PathVariable String numero, HttpServletRequest request) {
        return ejecutarConsulta(numero, "RUC", request);
    }

    private ResponseEntity<?> ejecutarConsulta(String documento, String tipo, HttpServletRequest request) {
        try {
            String ip = obtenerIp(request);
            Map<String, Object> resultado = decolectaService.consultarDocumento(documento, tipo, ip);
            return ResponseEntity.ok(resultado);
        } catch (DecolectaService.DecolectaException e) {
            return ResponseEntity.status(e.getStatus()).body(Map.of("error", e.getMessage()));
        }
    }

    private String obtenerIp(HttpServletRequest request) {
        String fwd = request.getHeader("X-Forwarded-For");
        if (fwd != null && !fwd.isBlank()) {
            return fwd.split(",")[0].trim();
        }
        return request.getRemoteAddr();
    }
}
