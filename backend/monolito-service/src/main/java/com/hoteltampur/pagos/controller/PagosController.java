package com.hoteltampur.pagos.controller;

import com.hoteltampur.pagos.service.PagoService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
@CrossOrigin(origins = "*")
public class PagosController {

    public record PagoRequest(String codigoReserva, String metodo, String voucherUrl,
                              String nombre, String correo, Double monto) {}

    public record Pago(String id, String codigoReserva, String metodo, String estado, String voucher, Double monto) {}

    private final PagoService pagoService;

    public PagosController(PagoService pagoService) {
        this.pagoService = pagoService;
    }

    @PostMapping("/pagos")
    public ResponseEntity<Pago> procesarPago(@RequestBody PagoRequest r) {
        return ResponseEntity.ok(pagoService.procesar(r));
    }

    @GetMapping("/pagos/{id}")
    public ResponseEntity<Pago> obtenerPago(@PathVariable String id) {
        return pagoService.buscarPorId(id)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }
}
