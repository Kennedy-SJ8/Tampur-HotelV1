package com.hoteltampur.reservas.service;

import com.hoteltampur.pagos.repository.PagoRepository;
import com.hoteltampur.reservas.model.Habitacion;
import com.hoteltampur.reservas.model.HabitacionEntity;
import com.hoteltampur.reservas.model.Reserva;
import com.hoteltampur.reservas.model.ReservaEntity;
import com.hoteltampur.reservas.model.ReservaRequest;
import com.hoteltampur.reservas.repository.HabitacionRepository;
import com.hoteltampur.reservas.repository.ReservaRepository;
import com.hoteltampur.shared.port.NotificacionReservaPort;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * SRP + DIP: Orquesta el ciclo de vida de reservas delegando validación,
 * disponibilidad y notificaciones a componentes desacoplados.
 */
@Service
public class ReservaService {

    private static final Logger log = LoggerFactory.getLogger(ReservaService.class);
    private static final Map<String, Double> TARIFAS_DEFAULT = Map.of(
            "Simple", 60.0,
            "Matrimonial", 80.0,
            "Queen", 120.0,
            "King", 140.0
    );

    private final HabitacionRepository habitacionRepo;
    private final ReservaRepository reservaRepo;
    private final PagoRepository pagoRepo;
    private final DisponibilidadService disponibilidadService;
    private final ReservaValidator validator;
    private final NotificacionReservaPort notificacionPort;
    private final Clock clock;

    public ReservaService(HabitacionRepository habitacionRepo,
                          ReservaRepository reservaRepo,
                          PagoRepository pagoRepo,
                          DisponibilidadService disponibilidadService,
                          ReservaValidator validator,
                          NotificacionReservaPort notificacionPort,
                          Clock clock) {
        this.habitacionRepo = habitacionRepo;
        this.reservaRepo = reservaRepo;
        this.pagoRepo = pagoRepo;
        this.disponibilidadService = disponibilidadService;
        this.validator = validator;
        this.notificacionPort = notificacionPort;
        this.clock = clock;
    }

    public List<Habitacion> listarHabitacionesOrdenadas() {
        return habitacionRepo.findAll().stream()
                .sorted(Comparator.comparingInt(HabitacionEntity::getPisoSeguro)
                        .thenComparingInt(HabitacionEntity::getNumeroSeguro))
                .map(HabitacionEntity::toRecord)
                .toList();
    }

    @Transactional
    public synchronized ResponseEntity<?> crearReserva(ReservaRequest r) {
        if (r != null && r.idempotencyKey() != null && !r.idempotencyKey().isBlank()) {
            Optional<ReservaEntity> existente = reservaRepo.findByIdempotencyKey(r.idempotencyKey().trim());
            if (existente.isPresent()) {
                return ResponseEntity.ok(existente.get().toRecord());
            }
        }

        List<String> errores = validator.validar(r);
        if (!errores.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("errores", errores));
        }

        List<ReservaEntity> duplicadas = reservaRepo.buscarDuplicada(
                r.dni().trim(), r.tipoHabitacion(), r.fechaEntrada(), r.fechaSalida());
        if (!duplicadas.isEmpty()) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                    "error", "Ya existe una reserva activa con estos datos.",
                    "reservaExistente", duplicadas.get(0).toRecord()
            ));
        }

        String numAsignado = disponibilidadService.asignarHabitacionLibre(
                r.tipoHabitacion(), r.fechaEntrada(), r.fechaSalida(), r.numeroHabitacionPreferida());
        if (numAsignado == null) {
            return ResponseEntity.badRequest().body(Map.of("errores", List.of(
                    "No hay habitaciones disponibles de tipo " + r.tipoHabitacion() + " para las fechas seleccionadas.")));
        }

        double precioNoche = obtenerPrecioNoche(r.tipoHabitacion());
        long noches = Math.max(1, ChronoUnit.DAYS.between(r.fechaEntrada(), r.fechaSalida()));
        String codigo = generarCodigoUnico();
        String qrToken = "TMPQR-" + UUID.randomUUID().toString().replace("-", "").toUpperCase();
        String dniLimpio = r.dni().trim();
        String tipoDoc = (r.tipoDocumento() != null && !r.tipoDocumento().isBlank())
                ? r.tipoDocumento().trim().toUpperCase()
                : (dniLimpio.matches("^\\d{8}$") ? "DNI" : (dniLimpio.matches("^\\d{11}$") ? "RUC" : "PASAPORTE"));

        ReservaEntity entity = new ReservaEntity(
                codigo, r.tipoHabitacion(), r.nombre().trim(), dniLimpio,
                r.correo() == null ? null : r.correo().trim(),
                r.telefono() == null ? null : r.telefono().trim(),
                r.fechaEntrada(), r.fechaSalida(), (int) noches,
                precioNoche * noches, "Pendiente"
        );
        entity.setTipoDocumento(tipoDoc);
        entity.setDocumentoVerificado(Boolean.TRUE.equals(r.documentoVerificado()));
        entity.setMetodoPago(r.metodoPago() != null ? r.metodoPago().trim().toLowerCase() : "efectivo");
        entity.setHuespedes(r.huespedes() != null ? r.huespedes() : 1);
        entity.setNumeroHabitacion(numAsignado);
        entity.setQrToken(qrToken);
        entity.setEstadoEstadia("PENDIENTE");
        if (r.idempotencyKey() != null && !r.idempotencyKey().isBlank()) {
            entity.setIdempotencyKey(r.idempotencyKey().trim());
        }

        ReservaEntity guardada = reservaRepo.save(entity);
        disponibilidadService.bloquearFechas(guardada.getFechaEntrada(), guardada.getFechaSalida(), numAsignado, codigo);

        Reserva record = guardada.toRecord();
        notificacionPort.enviarConfirmacionReserva(record);
        log.info("Reserva creada: {} -> Hab {}", codigo, numAsignado);
        return ResponseEntity.status(HttpStatus.CREATED).body(record);
    }

    public List<Reserva> listarReservas() {
        return reservaRepo.findAll().stream()
                .sorted(Comparator.comparing(ReservaEntity::getCreadoEn,
                        Comparator.nullsLast(Comparator.reverseOrder())))
                .map(ReservaEntity::toRecord)
                .toList();
    }

    public Optional<Reserva> obtenerPorCodigo(String codigo) {
        return reservaRepo.findByCodigoIgnoreCase(codigo).map(ReservaEntity::toRecord);
    }

    @Transactional
    public ResponseEntity<?> actualizarEstado(String codigo, String nuevoEstado) {
        if (!List.of("Pendiente", "Confirmada", "Cancelada").contains(nuevoEstado)) {
            return ResponseEntity.badRequest().body(Map.of("error", "Estado no válido."));
        }
        return reservaRepo.findByCodigoIgnoreCase(codigo).map(actual -> {
            actual.setEstado(nuevoEstado);
            if ("Cancelada".equals(nuevoEstado)) {
                actual.setEstadoEstadia("CANCELADA");
                disponibilidadService.liberarFechasDeReserva(actual.getCodigo());
                pagoRepo.findTopByCodigoReservaIgnoreCaseOrderByCreadoEnDesc(actual.getCodigo()).ifPresent(p -> {
                    if (!"RECHAZADO".equalsIgnoreCase(p.getEstado())) {
                        p.setEstado("RECHAZADO");
                        p.setVerificadoPor("CANCELACION_RESERVA");
                        p.setVerificadoEn(LocalDateTime.now(clock));
                        pagoRepo.save(p);
                    }
                });
            } else {
                if ("CANCELADA".equalsIgnoreCase(actual.getEstadoEstadia())
                        || "RECHAZADA".equalsIgnoreCase(actual.getEstadoEstadia())) {
                    actual.setEstadoEstadia("PENDIENTE");
                }
                if (actual.getNumeroHabitacion() == null || actual.getNumeroHabitacion().isBlank()) {
                    String num = disponibilidadService.asignarHabitacionLibre(
                            actual.getTipoHabitacion(), actual.getFechaEntrada(), actual.getFechaSalida(), null);
                    if (num != null) actual.setNumeroHabitacion(num);
                }
                disponibilidadService.liberarFechasDeReserva(actual.getCodigo());
                disponibilidadService.bloquearFechas(actual.getFechaEntrada(), actual.getFechaSalida(),
                        actual.getNumeroHabitacion(), actual.getCodigo());
                if ("Confirmada".equals(nuevoEstado) && "efectivo".equalsIgnoreCase(actual.getMetodoPago())) {
                    pagoRepo.findTopByCodigoReservaIgnoreCaseOrderByCreadoEnDesc(actual.getCodigo()).ifPresent(p -> {
                        if (!"APROBADO".equalsIgnoreCase(p.getEstado())) {
                            p.setEstado("APROBADO");
                            p.setVerificadoPor("RECEPCION_EFECTIVO");
                            p.setVerificadoEn(LocalDateTime.now(clock));
                            pagoRepo.save(p);
                        }
                    });
                }
            }
            reservaRepo.save(actual);
            return ResponseEntity.ok(Map.of("ok", true, "reserva", actual.toRecord()));
        }).orElse(ResponseEntity.notFound().build());
    }

    @Transactional
    public ResponseEntity<?> asignarHabitacion(String codigo, String numeroHabitacion) {
        ReservaEntity actual = reservaRepo.findByCodigoIgnoreCase(codigo).orElse(null);
        if (actual == null) return ResponseEntity.notFound().build();
        if (numeroHabitacion == null || numeroHabitacion.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Indique el número de habitación (ej. 101, 204, 403)."));
        }
        String nuevoNum = numeroHabitacion.trim().toUpperCase();
        actual.setNumeroHabitacion(nuevoNum);
        reservaRepo.save(actual);

        disponibilidadService.liberarFechasDeReserva(actual.getCodigo());
        if (!"Cancelada".equals(actual.getEstado())) {
            disponibilidadService.bloquearFechas(actual.getFechaEntrada(), actual.getFechaSalida(), nuevoNum, actual.getCodigo());
        }
        return ResponseEntity.ok(actual.toRecord());
    }

    @Transactional
    public boolean eliminarReserva(String codigo) {
        Optional<ReservaEntity> opt = reservaRepo.findByCodigoIgnoreCase(codigo);
        if (opt.isEmpty()) return false;
        String idReal = opt.get().getCodigo();
        disponibilidadService.liberarFechasDeReserva(idReal);
        reservaRepo.deleteById(idReal);
        return true;
    }

    @Transactional
    public Map<String, Double> actualizarPrecios(Map<String, Double> body) {
        Map<String, Double> actualizadas = new LinkedHashMap<>(TARIFAS_DEFAULT);
        body.forEach((tipo, precio) -> {
            if (precio != null && precio >= 0 && TARIFAS_DEFAULT.containsKey(tipo)) {
                actualizadas.put(tipo, precio);
                habitacionRepo.findByTipo(tipo).forEach(h -> {
                    h.setPrecioNoche(precio);
                    habitacionRepo.save(h);
                });
            }
        });
        return actualizadas;
    }

    private double obtenerPrecioNoche(String tipo) {
        return habitacionRepo.findByTipo(tipo).stream()
                .mapToDouble(HabitacionEntity::getPrecioNoche)
                .filter(p -> p > 0)
                .findFirst()
                .orElseGet(() -> TARIFAS_DEFAULT.getOrDefault(tipo, 80.0));
    }

    private String generarCodigoUnico() {
        String codigo;
        do {
            codigo = "TMP-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase();
        } while (reservaRepo.existsById(codigo));
        return codigo;
    }
}
