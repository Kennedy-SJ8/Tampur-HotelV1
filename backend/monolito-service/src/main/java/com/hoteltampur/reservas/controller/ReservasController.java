package com.hoteltampur.reservas.controller;

import com.hoteltampur.backoffice.service.AuditLogService;
import com.hoteltampur.reservas.model.Habitacion;
import com.hoteltampur.reservas.model.HabitacionEntity;
import com.hoteltampur.reservas.model.Reserva;
import com.hoteltampur.reservas.model.ReservaRequest;
import com.hoteltampur.reservas.service.DisponibilidadService;
import com.hoteltampur.reservas.service.ReservaService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * SRP: Controlador delgado — únicamente enruta HTTP y delega a ReservaService / DisponibilidadService.
 */
@RestController
@RequestMapping("/api")
@CrossOrigin(origins = "*", methods = {RequestMethod.GET, RequestMethod.POST, RequestMethod.PATCH, RequestMethod.DELETE, RequestMethod.OPTIONS}, allowedHeaders = "*")
public class ReservasController {

    private final ReservaService reservaService;
    private final DisponibilidadService disponibilidadService;
    private final AuditLogService auditLogService;

    public ReservasController(ReservaService reservaService,
                              DisponibilidadService disponibilidadService,
                              AuditLogService auditLogService) {
        this.reservaService = reservaService;
        this.disponibilidadService = disponibilidadService;
        this.auditLogService = auditLogService;
    }

    @GetMapping("/habitaciones")
    public List<Habitacion> habitaciones() {
        return reservaService.listarHabitacionesOrdenadas();
    }

    @GetMapping("/disponibilidad")
    public List<Habitacion> disponibilidad(@RequestParam LocalDate fechaEntrada,
                                           @RequestParam LocalDate fechaSalida) {
        return disponibilidadService.listarDisponiblesEnFechas(fechaEntrada, fechaSalida).stream()
                .map(HabitacionEntity::toRecord)
                .toList();
    }

    @PostMapping("/reservas")
    public ResponseEntity<?> crearReserva(@Valid @RequestBody ReservaRequest r) {
        return reservaService.crearReserva(r);
    }

    @GetMapping("/reservas")
    public List<Reserva> listarReservas() {
        return reservaService.listarReservas();
    }

    @GetMapping("/reservas/{codigo}")
    public ResponseEntity<Reserva> obtenerReserva(@PathVariable String codigo) {
        return reservaService.obtenerPorCodigo(codigo)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @PatchMapping("/reservas/{codigo}/estado")
    @PreAuthorize("hasAnyRole('SUPERADMIN', 'RECEPCION')")
    public ResponseEntity<?> actualizarEstado(@PathVariable String codigo,
                                              @RequestBody Map<String, String> body,
                                              HttpServletRequest req) {
        String estado = body.getOrDefault("estado", "");
        ResponseEntity<?> res = reservaService.actualizarEstado(codigo, estado);
        if (res.getStatusCode().is2xxSuccessful() && "Confirmada".equalsIgnoreCase(estado)) {
            auditLogService.registrarActual("RESERVA_ACEPTADA", "reservas/" + codigo, "Confirmada por recepción", req.getRemoteAddr());
        }
        return res;
    }

    @PatchMapping("/reservas/{codigo}/habitacion")
    @PreAuthorize("hasAnyRole('SUPERADMIN', 'RECEPCION')")
    public ResponseEntity<?> asignarHabitacion(@PathVariable String codigo,
                                               @RequestBody Map<String, String> body,
                                               HttpServletRequest req) {
        String num = body.getOrDefault("numeroHabitacion", "");
        ResponseEntity<?> res = reservaService.asignarHabitacion(codigo, num);
        if (res.getStatusCode().is2xxSuccessful()) {
            auditLogService.registrarActual("ASIGNAR_HABITACION", "reservas/" + codigo, "Habitación: " + num, req.getRemoteAddr());
        }
        return res;
    }

    @DeleteMapping("/reservas/{codigo}")
    @PreAuthorize("hasRole('SUPERADMIN')")
    public ResponseEntity<Void> eliminarReserva(@PathVariable String codigo, HttpServletRequest req) {
        boolean ok = reservaService.eliminarReserva(codigo);
        if (ok) {
            auditLogService.registrarActual("ELIMINAR_RESERVA", "reservas/" + codigo, "Reserva eliminada", req.getRemoteAddr());
            return ResponseEntity.noContent().build();
        }
        return ResponseEntity.notFound().build();
    }

    @PatchMapping("/admin/precios")
    @PreAuthorize("hasRole('SUPERADMIN')")
    public ResponseEntity<Map<String, Double>> actualizarPrecios(@RequestBody Map<String, Double> body, HttpServletRequest req) {
        Map<String, Double> res = reservaService.actualizarPrecios(body);
        auditLogService.registrarActual("CAMBIO_TARIFAS", "admin/precios", body.toString(), req.getRemoteAddr());
        return ResponseEntity.ok(res);
    }
}
