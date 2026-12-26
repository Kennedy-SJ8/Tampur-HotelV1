package com.hoteltampur.pagos.controller;

import com.hoteltampur.pagos.service.PagoService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
@CrossOrigin(origins = "*")
public class PagosController {

    public record PagoRequest(String codigoReserva, String metodo, String voucherUrl,
                              String numeroOperacion, String voucherImagen,
                              String nombre, String correo, Double monto) {}

    public record Pago(String id, String codigoReserva, String metodo, String estado,
                       String voucher, Double monto, String numeroOperacion,
                       boolean tieneCaptura, String verificadoPor,
                       LocalDateTime verificadoEn, LocalDateTime creadoEn) {}

    public record PagoDetalle(String id, String codigoReserva, String metodo, String estado,
                              String voucher, Double monto, String numeroOperacion,
                              String voucherImagen, String verificadoPor,
                              LocalDateTime verificadoEn, LocalDateTime creadoEn) {}

    public record VerificarPagoRequest(boolean aprobar) {}

    public record WebhookBilleteraRequest(String app, Double monto, String texto, String remitente) {}

    private final PagoService pagoService;

    public PagosController(PagoService pagoService) {
        this.pagoService = pagoService;
    }

    @PostMapping("/pagos")
    public ResponseEntity<Pago> procesarPago(@RequestBody PagoRequest r) {
        return ResponseEntity.ok(pagoService.procesar(r));
    }

    @GetMapping("/pagos")
    @PreAuthorize("hasAnyRole('SUPERADMIN', 'RECEPCION', 'CAJA')")
    public List<Pago> listarPagos() {
        return pagoService.listarRecientes();
    }

    @GetMapping("/pagos/{id}")
    @PreAuthorize("hasAnyRole('SUPERADMIN', 'RECEPCION', 'CAJA')")
    public ResponseEntity<Pago> obtenerPago(@PathVariable String id) {
        return pagoService.buscarPorId(id)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @GetMapping("/pagos/reserva/{codigo}")
    @PreAuthorize("hasAnyRole('SUPERADMIN', 'RECEPCION', 'CAJA')")
    public ResponseEntity<PagoDetalle> obtenerDetallePorReserva(@PathVariable String codigo) {
        return pagoService.buscarDetallePorReserva(codigo)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @PostMapping("/pagos/{id}/verificar")
    @PreAuthorize("hasAnyRole('SUPERADMIN', 'RECEPCION')")
    public ResponseEntity<?> verificarPago(@PathVariable String id,
                                           @RequestBody VerificarPagoRequest body,
                                           Authentication auth,
                                           HttpServletRequest req) {
        String operador = auth != null ? auth.getName() : "recepcion";
        try {
            return ResponseEntity.ok(pagoService.verificarPago(id, body.aprobar(), operador, req.getRemoteAddr()));
        } catch (IllegalStateException ex) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", ex.getMessage()));
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest().body(Map.of("error", ex.getMessage()));
        }
    }

    @PostMapping("/pagos/webhook-billetera")
    public ResponseEntity<?> webhookBilletera(@RequestBody WebhookBilleteraRequest body,
                                              @RequestHeader(value = "X-Webhook-Secret", required = false) String secret,
                                              HttpServletRequest req) {
        try {
            Map<String, Object> res = pagoService.procesarWebhookBilletera(
                    body.app(), body.monto(), body.texto(), body.remitente(), secret, req.getRemoteAddr());
            return ResponseEntity.ok(res);
        } catch (SecurityException ex) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("error", ex.getMessage()));
        }
    }
}
