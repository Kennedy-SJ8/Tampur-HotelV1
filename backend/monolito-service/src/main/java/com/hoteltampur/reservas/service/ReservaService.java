package com.hoteltampur.reservas.service;

import com.hoteltampur.backoffice.repository.LimpiezaDiariaRepository;
import com.hoteltampur.pagos.model.PagoEntity;
import com.hoteltampur.pagos.repository.PagoRepository;
import com.hoteltampur.reservas.model.EventoQrEntity;
import com.hoteltampur.reservas.model.Habitacion;
import com.hoteltampur.reservas.model.HabitacionEntity;
import com.hoteltampur.reservas.model.Reserva;
import com.hoteltampur.reservas.model.ReservaEntity;
import com.hoteltampur.reservas.model.ReservaManualRequest;
import com.hoteltampur.reservas.model.ReservaRequest;
import com.hoteltampur.reservas.repository.EventoQrRepository;
import com.hoteltampur.reservas.repository.HabitacionRepository;
import com.hoteltampur.reservas.repository.ReservaRepository;
import com.hoteltampur.shared.port.NotificacionReservaPort;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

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
    private final EventoQrRepository eventoQrRepo;
    private final LimpiezaDiariaRepository limpiezaRepo;
    private final DisponibilidadService disponibilidadService;
    private final ReservaValidator validator;
    private final NotificacionReservaPort notificacionPort;
    private final Clock clock;
    private final ConcurrentHashMap<String, Object> reservaLocks = new ConcurrentHashMap<>();

    private Object lockFor(String codigo) {
        return reservaLocks.computeIfAbsent(codigo == null ? "" : codigo.trim().toUpperCase(), k -> new Object());
    }

    public ReservaService(HabitacionRepository habitacionRepo,
                          ReservaRepository reservaRepo,
                          PagoRepository pagoRepo,
                          EventoQrRepository eventoQrRepo,
                          LimpiezaDiariaRepository limpiezaRepo,
                          DisponibilidadService disponibilidadService,
                          ReservaValidator validator,
                          NotificacionReservaPort notificacionPort,
                          Clock clock) {
        this.habitacionRepo = habitacionRepo;
        this.reservaRepo = reservaRepo;
        this.pagoRepo = pagoRepo;
        this.eventoQrRepo = eventoQrRepo;
        this.limpiezaRepo = limpiezaRepo;
        this.disponibilidadService = disponibilidadService;
        this.validator = validator;
        this.notificacionPort = notificacionPort;
        this.clock = clock;
    }

    @Cacheable("habitaciones")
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

        List<ReservaEntity> duplicadas = reservaRepo.buscarSolapamientoPorHuesped(
                r.dni().trim(), r.fechaEntrada(), r.fechaSalida());
        if (!duplicadas.isEmpty()) {
            ReservaEntity ex = duplicadas.get(0);
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                    "error", "Ya tienes una reserva activa (" + ex.getCodigo() + ") para fechas que se cruzan ("
                            + ex.getFechaEntrada() + " al " + ex.getFechaSalida() + "). No se permiten reservas duplicadas.",
                    "reservaExistente", ex.toRecord()
            ));
        }

        String numAsignado = disponibilidadService.asignarHabitacionLibre(
                r.tipoHabitacion(), r.fechaEntrada(), r.fechaSalida(), r.numeroHabitacionPreferida());
        if (numAsignado == null) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                    "error", "No hay habitaciones disponibles de tipo " + r.tipoHabitacion() + " para las fechas seleccionadas.",
                    "errores", List.of("No hay habitaciones disponibles de tipo " + r.tipoHabitacion() + " para las fechas seleccionadas.")
            ));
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

        ReservaEntity guardada;
        try {
            guardada = reservaRepo.saveAndFlush(entity);
            disponibilidadService.bloquearFechas(guardada.getFechaEntrada(), guardada.getFechaSalida(), numAsignado, codigo);
        } catch (DataIntegrityViolationException | IllegalStateException ex) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                    "error", "Esta habitación acaba de ser reservada simultáneamente por otro huésped. Intente elegir otra habitación."
            ));
        }

        Reserva record = guardada.toRecord();
        notificacionPort.enviarConfirmacionReserva(record);
        log.info("Reserva creada: {} -> Hab {}", codigo, numAsignado);
        return ResponseEntity.status(HttpStatus.CREATED).body(record);
    }

    @Transactional
    public synchronized ResponseEntity<?> crearReservaManual(ReservaManualRequest r, String operador) {
        if (r == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Datos de reserva manual vacíos."));
        }
        String tipoHab = r.tipoHabitacion() == null ? "" : r.tipoHabitacion().trim();
        String nombre = r.nombre() == null ? "" : r.nombre().trim();
        String dni = r.dni() == null ? "" : r.dni().trim().toUpperCase();
        String correo = (r.correo() != null && !r.correo().isBlank()) ? r.correo().trim() : null;
        String telefono = (r.telefono() != null && !r.telefono().isBlank()) ? r.telefono().trim() : null;
        String metodoPago = (r.metodoPago() != null && !r.metodoPago().isBlank()) ? r.metodoPago().trim().toLowerCase() : "efectivo";
        int huespedes = (r.huespedes() != null && r.huespedes() >= 1 && r.huespedes() <= 4) ? r.huespedes() : 1;
        String opNombre = (operador != null && !operador.isBlank()) ? operador.trim() : "admin";

        ReservaRequest paraValidar = new ReservaRequest(
                tipoHab, nombre, dni, r.tipoDocumento(), r.documentoVerificado(),
                correo, telefono, r.fechaEntrada(), r.fechaSalida(), metodoPago,
                huespedes, null, r.numeroHabitacionPreferida()
        );
        List<String> errores = validator.validar(paraValidar);
        if (!errores.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("error", errores.get(0), "errores", errores));
        }

        LocalDateTime ahoraLima = LocalDateTime.now(clock);
        LocalDate hoyLima = ahoraLima.toLocalDate();
        boolean checkinAhora = Boolean.TRUE.equals(r.checkinInmediato());
        if (checkinAhora && !r.fechaEntrada().equals(hoyLima)) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                    "error", "El Check-in inmediato solo se permite cuando la fecha de llegada es hoy (" + hoyLima + ")."
            ));
        }

        List<ReservaEntity> duplicadas = reservaRepo.buscarSolapamientoPorHuesped(dni, r.fechaEntrada(), r.fechaSalida());
        if (!duplicadas.isEmpty()) {
            ReservaEntity ex = duplicadas.get(0);
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                    "error", "Este huésped ya tiene una reserva activa (" + ex.getCodigo() + ") entre "
                            + ex.getFechaEntrada() + " y " + ex.getFechaSalida() + "."
            ));
        }

        String numAsignado;
        String pref = (r.numeroHabitacionPreferida() != null && !r.numeroHabitacionPreferida().isBlank())
                ? r.numeroHabitacionPreferida().trim().toUpperCase() : null;
        if (pref != null) {
            HabitacionEntity habPref = habitacionRepo.findById(pref).orElse(null);
            if (habPref == null) {
                return ResponseEntity.badRequest().body(Map.of("error", "La habitación #" + pref + " no existe."));
            }
            if (!tipoHab.equalsIgnoreCase(habPref.getTipo())) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                        "error", "La habitación #" + pref + " es de tipo " + habPref.getTipo() + ", no " + tipoHab + "."
                ));
            }
            if ("Mantenimiento".equalsIgnoreCase(habPref.getEstado())) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                        "error", "La habitación #" + pref + " está en Mantenimiento. Elija otra habitación."
                ));
            }
            if (checkinAhora && !"Libre".equalsIgnoreCase(habPref.getEstado())) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                        "error", "La habitación #" + pref + " se encuentra " + habPref.getEstado()
                                + " actualmente. Para Check-in inmediato elija una habitación Libre o deje Asignación automática."
                ));
            }
            if (!disponibilidadService.estaDisponible(pref, r.fechaEntrada(), r.fechaSalida())) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                        "error", "La habitación #" + pref + " ya está reservada en esas fechas. Elija otra habitación o cambie las fechas."
                ));
            }
            numAsignado = pref;
        } else if (checkinAhora) {
            numAsignado = habitacionRepo.findByTipo(tipoHab).stream()
                    .filter(h -> "Libre".equalsIgnoreCase(h.getEstado()))
                    .sorted(Comparator.comparingInt(HabitacionEntity::getPisoSeguro)
                            .thenComparingInt(HabitacionEntity::getNumeroSeguro))
                    .map(HabitacionEntity::getId)
                    .filter(id -> disponibilidadService.estaDisponible(id, r.fechaEntrada(), r.fechaSalida()))
                    .findFirst()
                    .orElse(null);
            if (numAsignado == null) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                        "error", "No hay habitaciones " + tipoHab + " en estado Libre para Check-in inmediato hoy."
                ));
            }
        } else {
            numAsignado = disponibilidadService.asignarHabitacionLibre(
                    tipoHab, r.fechaEntrada(), r.fechaSalida(), null);
        }
        if (numAsignado == null) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                    "error", "No hay habitaciones disponibles de tipo " + tipoHab + " para esas fechas."
            ));
        }

        double precioNoche = obtenerPrecioNoche(tipoHab);
        long noches = Math.max(1, ChronoUnit.DAYS.between(r.fechaEntrada(), r.fechaSalida()));
        double total = precioNoche * noches;
        String codigo = generarCodigoUnico();
        String qrToken = "TMPQR-" + UUID.randomUUID().toString().replace("-", "").toUpperCase();
        String tipoDoc = (r.tipoDocumento() != null && !r.tipoDocumento().isBlank())
                ? r.tipoDocumento().trim().toUpperCase()
                : (dni.matches("^\\d{8}$") ? "DNI" : (dni.matches("^\\d{11}$") ? "RUC" : "PASAPORTE"));

        boolean pagoConfirmado = Boolean.TRUE.equals(r.pagoConfirmado()) || checkinAhora;
        String estadoReserva = pagoConfirmado ? "Confirmada" : "Pendiente";

        ReservaEntity entity = new ReservaEntity(
                codigo, tipoHab, nombre, dni, correo, telefono,
                r.fechaEntrada(), r.fechaSalida(), (int) noches, total, estadoReserva
        );
        entity.setTipoDocumento(tipoDoc);
        entity.setDocumentoVerificado(Boolean.TRUE.equals(r.documentoVerificado()));
        entity.setMetodoPago(metodoPago);
        entity.setHuespedes(huespedes);
        entity.setNumeroHabitacion(numAsignado);
        entity.setQrToken(qrToken);
        entity.setEstadoEstadia(checkinAhora ? "CHECKED_IN" : "PENDIENTE");
        if (checkinAhora) {
            entity.setCheckinRealEn(ahoraLima);
            entity.setCheckinPor(opNombre);
        }

        ReservaEntity guardada;
        try {
            guardada = reservaRepo.saveAndFlush(entity);
            disponibilidadService.bloquearFechas(guardada.getFechaEntrada(), guardada.getFechaSalida(), numAsignado, codigo);
        } catch (DataIntegrityViolationException | IllegalStateException ex) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                    "error", "La habitación seleccionada acaba de ocuparse simultáneamente. Elija otra habitación."
            ));
        }

        String pagoId = "PAG-" + UUID.randomUUID().toString().replace("-", "").substring(0, 10).toUpperCase();
        String voucher = "MAN-" + UUID.randomUUID().toString().replace("-", "").substring(0, 8).toUpperCase();
        PagoEntity pago = new PagoEntity(pagoId, codigo, metodoPago, pagoConfirmado ? "APROBADO" : "PENDIENTE", voucher, total);
        if (r.numeroOperacion() != null && !r.numeroOperacion().isBlank()) {
            pago.setNumeroOperacion(r.numeroOperacion().trim());
        }
        if (pagoConfirmado) {
            pago.setVerificadoPor(opNombre);
            pago.setVerificadoEn(ahoraLima);
        }
        pagoRepo.save(pago);

        if (checkinAhora) {
            habitacionRepo.findById(numAsignado.trim().toUpperCase()).ifPresent(h -> {
                h.setEstado("Ocupada");
                habitacionRepo.save(h);
            });
            String claveLimp = hoyLima + "_" + numAsignado.trim().toUpperCase();
            limpiezaRepo.findById(claveLimp).ifPresent(item -> {
                if (!item.isLimpiada()) {
                    item.setEstadoFlujo("bloqueada");
                    item.setHoraInicio(null);
                    item.setHoraFin(null);
                    item.setActualizadoEn(ahoraLima);
                    limpiezaRepo.save(item);
                }
            });
            EventoQrEntity evento = new EventoQrEntity(
                    "EVQ-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12).toUpperCase(),
                    codigo, qrToken, "CHECK_IN", nombre, dni, tipoHab, numAsignado,
                    huespedes, opNombre, "RECEPCION_MANUAL", "Reserva manual con Check-in inmediato"
            );
            eventoQrRepo.save(evento);
        }

        Reserva record = guardada.toRecord();
        if (correo != null) {
            notificacionPort.enviarConfirmacionReserva(record);
        }
        log.info("Reserva MANUAL creada por {}: {} -> Hab {} (pagoConfirmado={}, checkinAhora={})",
                opNombre, codigo, numAsignado, pagoConfirmado, checkinAhora);

        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of(
                "ok", true,
                "reserva", record,
                "pagoAprobado", pagoConfirmado,
                "checkinInmediato", checkinAhora
        ));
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
        synchronized (lockFor(codigo)) {
            Optional<ReservaEntity> opt = reservaRepo.findByCodigoIgnoreCase(codigo);
            if (opt.isEmpty()) return ResponseEntity.notFound().build();
            ReservaEntity actual = opt.get();

            String estQr = actual.getEstadoEstadia() == null ? "PENDIENTE" : actual.getEstadoEstadia().toUpperCase();
            if ("CHECKED_IN".equals(estQr) || "CHECKED_OUT".equals(estQr)) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                        "error", "La reserva " + actual.getCodigo() + " ya fue escaneada por QR (" + estQr
                                + "). No se puede volver a confirmar ni modificar su estado."
                ));
            }
            if (nuevoEstado.equalsIgnoreCase(actual.getEstado())) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                        "error", "La reserva " + actual.getCodigo() + " ya se encuentra " + nuevoEstado
                                + ". No se permiten operaciones duplicadas."
                ));
            }

            if ("Cancelada".equals(nuevoEstado)) {
                actual.setEstado("Cancelada");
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
                String numHab = actual.getNumeroHabitacion();
                disponibilidadService.liberarFechasDeReserva(actual.getCodigo());
                if (numHab == null || numHab.isBlank()
                        || !disponibilidadService.estaDisponible(numHab, actual.getFechaEntrada(), actual.getFechaSalida())) {
                    String libre = disponibilidadService.asignarHabitacionLibre(
                            actual.getTipoHabitacion(), actual.getFechaEntrada(), actual.getFechaSalida(), null);
                    if (libre == null) {
                        return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                                "error", "No hay habitaciones disponibles para reactivar la reserva " + actual.getCodigo() + " en esas fechas."
                        ));
                    }
                    actual.setNumeroHabitacion(libre);
                }
                actual.setEstado(nuevoEstado);
                if ("CANCELADA".equals(estQr) || "RECHAZADA".equals(estQr)) {
                    actual.setEstadoEstadia("PENDIENTE");
                }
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
        }
    }

    @Transactional
    public ResponseEntity<?> asignarHabitacion(String codigo, String numeroHabitacion) {
        synchronized (lockFor(codigo)) {
            ReservaEntity actual = reservaRepo.findByCodigoIgnoreCase(codigo).orElse(null);
            if (actual == null) return ResponseEntity.notFound().build();
            if ("Cancelada".equalsIgnoreCase(actual.getEstado()) || "CHECKED_OUT".equalsIgnoreCase(actual.getEstadoEstadia())) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                        "error", "No se puede reasignar habitación en una reserva cancelada o finalizada."
                ));
            }
            if (numeroHabitacion == null || numeroHabitacion.isBlank()) {
                return ResponseEntity.badRequest().body(Map.of("error", "Indique el número de habitación (ej. 101, 204, 403)."));
            }
            String nuevoNum = numeroHabitacion.trim().toUpperCase();
            disponibilidadService.liberarFechasDeReserva(actual.getCodigo());
            if (!disponibilidadService.estaDisponible(nuevoNum, actual.getFechaEntrada(), actual.getFechaSalida())) {
                if (actual.getNumeroHabitacion() != null && !actual.getNumeroHabitacion().isBlank()) {
                    disponibilidadService.bloquearFechas(actual.getFechaEntrada(), actual.getFechaSalida(),
                            actual.getNumeroHabitacion(), actual.getCodigo());
                }
                return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                        "error", "La habitación " + nuevoNum + " ya está ocupada o reservada en esas fechas."
                ));
            }
            actual.setNumeroHabitacion(nuevoNum);
            reservaRepo.save(actual);
            disponibilidadService.bloquearFechas(actual.getFechaEntrada(), actual.getFechaSalida(), nuevoNum, actual.getCodigo());
            return ResponseEntity.ok(actual.toRecord());
        }
    }

    @Transactional
    public ResponseEntity<?> extenderEstadia(String codigo, int nochesAdicionales) {
        if (nochesAdicionales < 1 || nochesAdicionales > 30) {
            return ResponseEntity.badRequest().body(Map.of(
                    "error", "Indique entre 1 y 30 noches adicionales para extender la estadía."
            ));
        }
        synchronized (lockFor(codigo)) {
            ReservaEntity actual = reservaRepo.findByCodigoIgnoreCase(codigo).orElse(null);
            if (actual == null) return ResponseEntity.notFound().build();

            String estQr = actual.getEstadoEstadia() == null ? "PENDIENTE" : actual.getEstadoEstadia().toUpperCase();
            if ("Cancelada".equalsIgnoreCase(actual.getEstado()) || "CHECKED_OUT".equals(estQr)) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                        "error", "No se puede extender una reserva cancelada o que ya realizó Check-out."
                ));
            }

            LocalDate salidaAnterior = actual.getFechaSalida();
            LocalDate nuevaSalida = salidaAnterior.plusDays(nochesAdicionales);
            String numHab = actual.getNumeroHabitacion();

            if (numHab != null && !numHab.isBlank()) {
                if (!disponibilidadService.estaDisponible(numHab, salidaAnterior, nuevaSalida)) {
                    return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                            "error", "La habitación " + numHab + " ya tiene otra reserva entre "
                                    + salidaAnterior + " y " + nuevaSalida
                                    + ". Reasigne otra habitación o reduzca las noches adicionales."
                    ));
                }
                try {
                    disponibilidadService.bloquearFechas(salidaAnterior, nuevaSalida, numHab, actual.getCodigo());
                } catch (DataIntegrityViolationException | IllegalStateException ex) {
                    return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                            "error", "Las fechas adicionales de la habitación " + numHab + " acaban de ocuparse."
                    ));
                }
            }

            double precioNoche = obtenerPrecioNoche(actual.getTipoHabitacion());
            double costoAdicional = precioNoche * nochesAdicionales;
            actual.setFechaSalida(nuevaSalida);
            actual.setNoches(actual.getNoches() + nochesAdicionales);
            actual.setTotal(actual.getTotal() + costoAdicional);
            // Reiniciar marca de alerta para avisar automáticamente en la nueva fecha de salida
            actual.setAlertaCheckoutEnviadaEn(null);
            reservaRepo.save(actual);

            Reserva record = actual.toRecord();
            notificacionPort.enviarConfirmacionReserva(record);
            log.info("Estadía extendida: {} (+{} noches, nueva salida {}, +S/ {})",
                    actual.getCodigo(), nochesAdicionales, nuevaSalida, costoAdicional);
            return ResponseEntity.ok(Map.of(
                    "ok", true,
                    "nochesAdicionales", nochesAdicionales,
                    "costoAdicional", costoAdicional,
                    "nuevaFechaSalida", nuevaSalida.toString(),
                    "reserva", record
            ));
        }
    }

    @Transactional
    public boolean eliminarReserva(String codigo) {
        Optional<ReservaEntity> opt = reservaRepo.findByCodigoIgnoreCase(codigo);
        if (opt.isEmpty()) return false;
        ReservaEntity entidad = opt.get();
        String idReal = entidad.getCodigo();
        String numHab = entidad.getNumeroHabitacion();

        disponibilidadService.liberarFechasDeReserva(idReal);
        eventoQrRepo.deleteByCodigoReservaIgnoreCase(idReal);
        pagoRepo.deleteByCodigoReservaIgnoreCase(idReal);
        reservaRepo.deleteById(idReal);

        // Si la habitación quedó Ocupada o en Limpieza sin otro huésped alojado, devolverla a Libre
        if (numHab != null && !numHab.isBlank()) {
            boolean otroAlojadoEnHab = reservaRepo.findByEstadoEstadia("CHECKED_IN").stream()
                    .anyMatch(r -> !idReal.equalsIgnoreCase(r.getCodigo())
                            && !"Cancelada".equalsIgnoreCase(r.getEstado())
                            && numHab.equalsIgnoreCase(r.getNumeroHabitacion()));
            if (!otroAlojadoEnHab) {
                habitacionRepo.findById(numHab.trim().toUpperCase()).ifPresent(h -> {
                    if ("Ocupada".equalsIgnoreCase(h.getEstado()) || "Limpieza".equalsIgnoreCase(h.getEstado())) {
                        h.setEstado("Libre");
                        habitacionRepo.save(h);
                    }
                });
            }
        }
        return true;
    }

    @Transactional
    @CacheEvict(value = "habitaciones", allEntries = true)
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
