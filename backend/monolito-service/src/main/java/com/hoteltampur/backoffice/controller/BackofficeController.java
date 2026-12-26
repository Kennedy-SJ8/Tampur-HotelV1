package com.hoteltampur.backoffice.controller;

import com.hoteltampur.backoffice.service.AuditLogService;
import com.hoteltampur.backoffice.service.LimpiezaService;
import com.hoteltampur.backoffice.service.LimpiezaService.LimpiezaItem;
import com.hoteltampur.backoffice.service.OcupacionService;
import com.hoteltampur.backoffice.service.OcupacionService.HabitacionPlanoDTO;
import com.hoteltampur.reservas.model.ReservaEntity;
import com.hoteltampur.reservas.repository.EventoQrRepository;
import com.hoteltampur.reservas.repository.ReservaRepository;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.Clock;
import java.time.LocalDate;
import java.util.*;
import java.util.stream.Collectors;

/**
 * SRP: Controlador delgado de Backoffice — delega ocupación y limpieza a servicios especializados.
 */
@RestController
@RequestMapping("/api")
@CrossOrigin(origins = "*", methods = {RequestMethod.GET, RequestMethod.POST, RequestMethod.PATCH, RequestMethod.DELETE, RequestMethod.OPTIONS}, allowedHeaders = "*")
public class BackofficeController {

    private final OcupacionService ocupacionService;
    private final LimpiezaService limpiezaService;
    private final ReservaRepository reservaRepository;
    private final EventoQrRepository eventoQrRepository;
    private final AuditLogService auditLogService;
    private final Clock clock;

    public BackofficeController(OcupacionService ocupacionService,
                                LimpiezaService limpiezaService,
                                ReservaRepository reservaRepository,
                                EventoQrRepository eventoQrRepository,
                                AuditLogService auditLogService,
                                Clock clock) {
        this.ocupacionService = ocupacionService;
        this.limpiezaService = limpiezaService;
        this.reservaRepository = reservaRepository;
        this.eventoQrRepository = eventoQrRepository;
        this.auditLogService = auditLogService;
        this.clock = clock;
    }

    @GetMapping("/ocupacion")
    public List<HabitacionPlanoDTO> estadoHotel() {
        return ocupacionService.obtenerPlanoCompleto();
    }

    @PatchMapping("/ocupacion/{id}/estado")
    public HabitacionPlanoDTO actualizarEstado(@PathVariable String id,
                                               @RequestBody Map<String, String> body,
                                               HttpServletRequest req) {
        String nuevo = body.getOrDefault("estado", "");
        HabitacionPlanoDTO dto = ocupacionService.cambiarEstado(id, nuevo);
        auditLogService.registrarActual("CAMBIO_ESTADO_HABITACION", "habitaciones/" + id, "Estado: " + nuevo, req.getRemoteAddr());
        return dto;
    }

    @GetMapping("/limpieza")
    public List<LimpiezaItem> limpiezaDeHoy() {
        return limpiezaService.listarLimpiezaDeHoy();
    }

    @PatchMapping("/limpieza/{numero}/estado")
    public ResponseEntity<?> actualizarLimpieza(@PathVariable int numero,
                                                @RequestBody Map<String, Object> body) {
        boolean limpiada = Boolean.TRUE.equals(body.get("limpiada"));
        String nuevoFlujo = body.getOrDefault("estadoFlujo", "").toString();
        try {
            return ResponseEntity.ok(limpiezaService.actualizarLimpieza(numero, limpiada, nuevoFlujo));
        } catch (IllegalStateException ex) {
            return ResponseEntity.status(409).body(Map.of("error", ex.getMessage()));
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest().body(Map.of("error", ex.getMessage()));
        }
    }

    @GetMapping("/reportes/ingresos")
    public Map<String, Object> ingresosDiarios() {
        List<ReservaEntity> todas = reservaRepository.findAll();
        double totalIngresos = todas.stream()
                .filter(r -> "Confirmada".equalsIgnoreCase(r.getEstado()) || "Pagada".equalsIgnoreCase(r.getEstado()))
                .mapToDouble(ReservaEntity::getTotal)
                .sum();

        long confirmadas = todas.stream().filter(r -> "Confirmada".equalsIgnoreCase(r.getEstado())).count();
        long pendientes = todas.stream().filter(r -> "Pendiente".equalsIgnoreCase(r.getEstado())).count();
        long checkinsTotales = eventoQrRepository.countByTipoEvento("CHECK_IN");
        long checkoutsTotales = eventoQrRepository.countByTipoEvento("CHECK_OUT");

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("fecha", LocalDate.now(clock).toString());
        out.put("ingresosTotales", totalIngresos);
        out.put("reservasConfirmadas", confirmadas);
        out.put("reservasPendientes", pendientes);
        out.put("checkinsQrTotales", checkinsTotales);
        out.put("checkoutsQrTotales", checkoutsTotales);
        return out;
    }

    @GetMapping("/bitacora/reservas")
    public List<Map<String, Object>> bitacoraReservas() {
        return reservaRepository.findAll().stream()
                .filter(r -> "Confirmada".equalsIgnoreCase(r.getEstado()))
                .sorted(Comparator.comparing(ReservaEntity::getCreadoEn,
                        Comparator.nullsLast(Comparator.reverseOrder())))
                .map(r -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("codigo", r.getCodigo());
                    m.put("huesped", r.getNombre());
                    m.put("habitacion", r.getTipoHabitacion());
                    m.put("numeroHabitacion", r.getNumeroHabitacion());
                    m.put("fechas", r.getFechaEntrada() + " → " + r.getFechaSalida());
                    m.put("total", r.getTotal());
                    m.put("estado", r.getEstado());
                    m.put("estadoEstadia", r.getEstadoEstadia());
                    return m;
                }).collect(Collectors.toList());
    }
}
