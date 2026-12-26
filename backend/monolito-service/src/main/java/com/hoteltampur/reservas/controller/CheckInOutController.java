package com.hoteltampur.reservas.controller;

import com.hoteltampur.backoffice.model.LimpiezaDiariaEntity;
import com.hoteltampur.backoffice.repository.LimpiezaDiariaRepository;
import com.hoteltampur.backoffice.service.AuditLogService;
import com.hoteltampur.pagos.repository.PagoRepository;
import com.hoteltampur.reservas.model.EventoQrEntity;
import com.hoteltampur.reservas.model.HabitacionEntity;
import com.hoteltampur.reservas.model.ReservaEntity;
import com.hoteltampur.reservas.repository.EventoQrRepository;
import com.hoteltampur.reservas.repository.HabitacionRepository;
import com.hoteltampur.reservas.repository.ReservaRepository;
import com.hoteltampur.reservas.service.QrTokenParser;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

@RestController
@RequestMapping("/api/checkin-out")
@CrossOrigin(origins = "*", methods = {RequestMethod.GET, RequestMethod.POST, RequestMethod.OPTIONS}, allowedHeaders = "*")
public class CheckInOutController {

    private static final Logger log = LoggerFactory.getLogger(CheckInOutController.class);
    private static final long COOLDOWN_CHECKOUT_MINUTOS = 5L;

    private final ReservaRepository reservaRepo;
    private final HabitacionRepository habitacionRepo;
    private final EventoQrRepository eventoQrRepo;
    private final LimpiezaDiariaRepository limpiezaRepo;
    private final PagoRepository pagoRepo;
    private final QrTokenParser qrTokenParser;
    private final AuditLogService auditLogService;
    private final Clock clock;
    private final ConcurrentHashMap<String, Object> qrLocks = new ConcurrentHashMap<>();

    private Object lockForQr(String codigo) {
        return qrLocks.computeIfAbsent(codigo == null ? "" : codigo.trim().toUpperCase(), k -> new Object());
    }

    public CheckInOutController(ReservaRepository reservaRepo,
                                HabitacionRepository habitacionRepo,
                                EventoQrRepository eventoQrRepo,
                                LimpiezaDiariaRepository limpiezaRepo,
                                PagoRepository pagoRepo,
                                QrTokenParser qrTokenParser,
                                AuditLogService auditLogService,
                                Clock clock) {
        this.reservaRepo = reservaRepo;
        this.habitacionRepo = habitacionRepo;
        this.eventoQrRepo = eventoQrRepo;
        this.limpiezaRepo = limpiezaRepo;
        this.pagoRepo = pagoRepo;
        this.qrTokenParser = qrTokenParser;
        this.auditLogService = auditLogService;
        this.clock = clock;
    }

    public record EscaneoRequest(
            String codigoQr,
            String accion,
            String metodoEscaneo,
            Boolean forzar,
            String observacion
    ) {}

    public record ConsultaPaseRequest(String codigo, String dni) {}

    @GetMapping("/pase/{qrToken}")
    public ResponseEntity<?> obtenerPasePorToken(@PathVariable String qrToken) {
        if (qrToken == null || qrToken.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Token QR inválido."));
        }
        return reservaRepo.findByQrToken(qrToken.trim())
                .map(r -> ResponseEntity.ok(construirPasePublico(r)))
                .orElse(ResponseEntity.status(HttpStatus.NOT_FOUND)
                        .body(Map.of("error", "No se encontró un pase QR válido.")));
    }

    @PostMapping("/consultar-pase")
    public ResponseEntity<?> consultarPaseHuesped(@RequestBody ConsultaPaseRequest req) {
        if (req == null || req.codigo() == null || req.codigo().isBlank()
                || req.dni() == null || req.dni().isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Ingrese su código de reserva y número de documento."));
        }
        Optional<ReservaEntity> opt = reservaRepo.findByCodigoIgnoreCase(req.codigo().trim());
        if (opt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "No encontramos una reserva con esos datos."));
        }
        ReservaEntity r = opt.get();
        String dniGuardado = r.getDni() == null ? "" : r.getDni().trim();
        if (!dniGuardado.equalsIgnoreCase(req.dni().trim())) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "No encontramos una reserva con esos datos."));
        }
        if (r.getQrToken() == null || r.getQrToken().isBlank()) {
            r.setQrToken("TMPQR-" + UUID.randomUUID().toString().replace("-", "").toUpperCase());
            reservaRepo.save(r);
        }
        return ResponseEntity.ok(construirPasePublico(r));
    }

    @PostMapping("/validar")
    public ResponseEntity<?> validarQr(@RequestBody EscaneoRequest req) {
        if (req == null || req.codigoQr() == null || req.codigoQr().isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Código QR vacío."));
        }
        Optional<ReservaEntity> opt = qrTokenParser.resolver(req.codigoQr());
        if (opt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "QR no reconocido. Verifique que corresponda a una reserva de Hotel Támpur."));
        }

        ReservaEntity r = opt.get();
        String estadoEstadia = r.getEstadoEstadia();
        String siguienteAccion;
        boolean bloqueado = false;
        String motivoBloqueo = null;
        boolean requiereConfirmacion = false;
        String aviso = null;

        if ("Cancelada".equalsIgnoreCase(r.getEstado())) {
            siguienteAccion = "BLOQUEADA";
            bloqueado = true;
            motivoBloqueo = "La reserva se encuentra CANCELADA.";
        } else if ("CHECKED_OUT".equalsIgnoreCase(estadoEstadia)) {
            siguienteAccion = "COMPLETADA";
            bloqueado = true;
            motivoBloqueo = "Esta reserva ya completó su Check-in y Check-out.";
        } else if ("CHECKED_IN".equalsIgnoreCase(estadoEstadia)) {
            siguienteAccion = "CHECK_OUT";
            if (r.getCheckinRealEn() != null) {
                long mins = Duration.between(r.getCheckinRealEn(), LocalDateTime.now(clock)).toMinutes();
                if (mins < COOLDOWN_CHECKOUT_MINUTOS) {
                    requiereConfirmacion = true;
                    aviso = "El Check-in fue registrado hace " + Math.max(0, mins)
                            + " min. Confirme si realmente desea registrar el Check-out ahora.";
                }
            }
        } else {
            siguienteAccion = "CHECK_IN";
            LocalDate hoyLima = LocalDate.now(clock);
            if (r.getFechaEntrada() != null && hoyLima.isBefore(r.getFechaEntrada())) {
                long diasFaltan = ChronoUnit.DAYS.between(hoyLima, r.getFechaEntrada());
                siguienteAccion = "BLOQUEADA";
                bloqueado = true;
                motivoBloqueo = "Check-in no habilitado todavía: la reserva inicia el " + r.getFechaEntrada()
                        + " (" + (diasFaltan == 1 ? "falta 1 día" : "faltan " + diasFaltan + " días")
                        + "). Solo se permite desde el mismo día de llegada.";
            } else if (r.getFechaSalida() != null && hoyLima.isAfter(r.getFechaSalida())) {
                siguienteAccion = "BLOQUEADA";
                bloqueado = true;
                motivoBloqueo = "Esta reserva venció el " + r.getFechaSalida() + " y ya no puede realizar Check-in.";
            } else if ("Pendiente".equalsIgnoreCase(r.getEstado())) {
                if ("efectivo".equalsIgnoreCase(r.getMetodoPago())) {
                    requiereConfirmacion = true;
                    aviso = String.format("COBRO EN EFECTIVO PENDIENTE: Debe cobrar S/ %.2f en recepción antes de entregar la llave y completar el Check-in.",
                            r.getTotal());
                } else {
                    aviso = "La reserva aún figura como Pendiente de pago/confirmación. Al hacer Check-in se confirmará automáticamente.";
                }
            }
        }

        Map<String, Object> resp = new LinkedHashMap<>();
        resp.put("valida", !bloqueado);
        resp.put("siguienteAccion", siguienteAccion);
        resp.put("bloqueado", bloqueado);
        if (motivoBloqueo != null) resp.put("motivoBloqueo", motivoBloqueo);
        resp.put("requiereConfirmacion", requiereConfirmacion);
        if (aviso != null) resp.put("aviso", aviso);
        resp.put("reserva", r.toRecord());
        resp.put("eventos", eventoQrRepo.findByCodigoReservaOrderByCreadoEnAsc(r.getCodigo()));
        return ResponseEntity.ok(resp);
    }

    @PostMapping("/escanear")
    @Transactional
    public ResponseEntity<?> escanearQr(@RequestBody EscaneoRequest req, HttpServletRequest httpReq) {
        if (req == null || req.codigoQr() == null || req.codigoQr().isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Código QR o reserva es obligatorio."));
        }

        Optional<ReservaEntity> optInit = qrTokenParser.resolver(req.codigoQr());
        if (optInit.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "Código QR no encontrado en el sistema."));
        }

        synchronized (lockForQr(optInit.get().getCodigo())) {
            ReservaEntity r = reservaRepo.findByCodigoIgnoreCase(optInit.get().getCodigo()).orElse(optInit.get());
            if ("Cancelada".equalsIgnoreCase(r.getEstado())) {
                return ResponseEntity.status(HttpStatus.CONFLICT)
                        .body(Map.of("error", "Acceso denegado: la reserva " + r.getCodigo() + " está CANCELADA."));
            }

        String estadoActual = r.getEstadoEstadia();
        String accionReq = (req.accion() == null || req.accion().isBlank())
                ? "AUTO" : req.accion().trim().toUpperCase();
        boolean forzar = Boolean.TRUE.equals(req.forzar());
        String metodo = (req.metodoEscaneo() == null || req.metodoEscaneo().isBlank())
                ? "QR_CAMARA" : req.metodoEscaneo().trim().toUpperCase();
        String operador = httpReq.getAttribute("adminUsuario") != null
                ? httpReq.getAttribute("adminUsuario").toString() : "admin";
        String observacion = req.observacion() != null ? req.observacion().trim() : null;

        if ("CHECKED_OUT".equalsIgnoreCase(estadoActual)) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                    "error", "La reserva " + r.getCodigo() + " ya completó su estadía (Check-out registrado).",
                    "reserva", r.toRecord()
            ));
        }

        String accionEjecutar = "AUTO".equals(accionReq)
                ? ("CHECKED_IN".equalsIgnoreCase(estadoActual) ? "CHECK_OUT" : "CHECK_IN")
                : accionReq;

        LocalDateTime ahoraLima = LocalDateTime.now(clock);
        LocalDate hoyLima = ahoraLima.toLocalDate();

        if ("CHECK_IN".equals(accionEjecutar)) {
            if ("CHECKED_IN".equalsIgnoreCase(estadoActual)) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                        "error", "El Check-in de " + r.getCodigo() + " ya fue registrado anteriormente.",
                        "reserva", r.toRecord()
                ));
            }
            if (r.getFechaEntrada() != null && hoyLima.isBefore(r.getFechaEntrada())) {
                long diasFaltan = ChronoUnit.DAYS.between(hoyLima, r.getFechaEntrada());
                return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                        "error", "Check-in no permitido antes de la fecha de llegada: esta reserva inicia el "
                                + r.getFechaEntrada() + " (" + (diasFaltan == 1 ? "falta 1 día" : "faltan " + diasFaltan + " días")
                                + "). El Check-in se habilita recién el mismo día de ingreso.",
                        "reserva", r.toRecord()
                ));
            }
            if (r.getFechaSalida() != null && hoyLima.isAfter(r.getFechaSalida())) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                        "error", "Esta reserva venció el " + r.getFechaSalida() + " y ya no puede realizar Check-in.",
                        "reserva", r.toRecord()
                ));
            }
            boolean esEfectivoPendiente = "efectivo".equalsIgnoreCase(r.getMetodoPago())
                    && "Pendiente".equalsIgnoreCase(r.getEstado());
            if (esEfectivoPendiente && !forzar) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                        "error", String.format("COBRO EN EFECTIVO PENDIENTE: Cobre S/ %.2f en recepción a %s antes de registrar el Check-in.",
                                r.getTotal(), r.getNombre()),
                        "requiereConfirmacion", true,
                        "requiereCobroEfectivo", true,
                        "montoCobrar", r.getTotal(),
                        "reserva", r.toRecord()
                ));
            }
            if (r.getQrToken() == null || r.getQrToken().isBlank()) {
                r.setQrToken("TMPQR-" + UUID.randomUUID().toString().replace("-", "").toUpperCase());
            }
            if (r.getNumeroHabitacion() == null || r.getNumeroHabitacion().isBlank()) {
                String habLibre = asignarPrimeraHabitacionDisponible(r.getTipoHabitacion());
                if (habLibre != null) r.setNumeroHabitacion(habLibre);
            }
            if ("Pendiente".equalsIgnoreCase(r.getEstado())) {
                r.setEstado("Confirmada");
            }
            if ("efectivo".equalsIgnoreCase(r.getMetodoPago())) {
                pagoRepo.findTopByCodigoReservaIgnoreCaseOrderByCreadoEnDesc(r.getCodigo()).ifPresent(p -> {
                    if (!"APROBADO".equalsIgnoreCase(p.getEstado())) {
                        p.setEstado("APROBADO");
                        p.setVerificadoPor(operador);
                        p.setVerificadoEn(ahoraLima);
                        pagoRepo.save(p);
                    }
                });
            }

            r.setEstadoEstadia("CHECKED_IN");
            r.setCheckinRealEn(ahoraLima);
            r.setCheckinPor(operador);
            reservaRepo.save(r);

            actualizarEstadoHabitacion(r.getNumeroHabitacion(), "Ocupada");
            bloquearLimpiezaMientrasOcupada(r.getNumeroHabitacion(), hoyLima);

            EventoQrEntity evento = new EventoQrEntity(
                    "EVQ-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12).toUpperCase(),
                    r.getCodigo(), r.getQrToken(), "CHECK_IN",
                    r.getNombre(), r.getDni(), r.getTipoHabitacion(), r.getNumeroHabitacion(),
                    r.getHuespedes(), operador, metodo, observacion
            );
            eventoQrRepo.save(evento);
            auditLogService.registrarActual("QR_CHECK_IN", "reservas/" + r.getCodigo(),
                    "Hab. " + r.getNumeroHabitacion() + " · " + r.getNombre() + " (" + metodo + ")", httpReq.getRemoteAddr());
            log.info("QR CHECK-IN registrado: reserva={}, hab={}, operador={}", r.getCodigo(), r.getNumeroHabitacion(), operador);

            return ResponseEntity.ok(Map.of(
                    "ok", true,
                    "accionEjecutada", "CHECK_IN",
                    "mensaje", "Check-in registrado con éxito para " + r.getNombre()
                            + (r.getNumeroHabitacion() != null ? " (Hab. " + r.getNumeroHabitacion() + ")" : ""),
                    "reserva", r.toRecord(),
                    "evento", evento,
                    "resumen", construirResumen()
            ));
        }

        if ("CHECK_OUT".equals(accionEjecutar)) {
            if (!"CHECKED_IN".equalsIgnoreCase(estadoActual)) {
                return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                        "error", "No se puede hacer Check-out sin haber registrado primero el Check-in.",
                        "reserva", r.toRecord()
                ));
            }
            if (!forzar && r.getCheckinRealEn() != null) {
                long mins = Duration.between(r.getCheckinRealEn(), ahoraLima).toMinutes();
                if (mins < COOLDOWN_CHECKOUT_MINUTOS) {
                    return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                            "error", "Check-in reciente (" + Math.max(0, mins)
                                    + " min). Confirme manualmente para evitar un Check-out accidental.",
                            "requiereConfirmacion", true,
                            "reserva", r.toRecord()
                    ));
                }
            }

            r.setEstadoEstadia("CHECKED_OUT");
            r.setCheckoutRealEn(ahoraLima);
            r.setCheckoutPor(operador);
            reservaRepo.save(r);

            actualizarEstadoHabitacion(r.getNumeroHabitacion(), "Limpieza");
            programarLimpiezaUrgente(r.getNumeroHabitacion(), hoyLima);

            EventoQrEntity evento = new EventoQrEntity(
                    "EVQ-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12).toUpperCase(),
                    r.getCodigo(), r.getQrToken() != null ? r.getQrToken() : r.getCodigo(), "CHECK_OUT",
                    r.getNombre(), r.getDni(), r.getTipoHabitacion(), r.getNumeroHabitacion(),
                    r.getHuespedes(), operador, metodo, observacion
            );
            eventoQrRepo.save(evento);
            auditLogService.registrarActual("QR_CHECK_OUT", "reservas/" + r.getCodigo(),
                    "Hab. " + r.getNumeroHabitacion() + " -> Limpieza · " + r.getNombre(), httpReq.getRemoteAddr());
            log.info("QR CHECK-OUT registrado: reserva={}, hab={}, operador={}", r.getCodigo(), r.getNumeroHabitacion(), operador);

            return ResponseEntity.ok(Map.of(
                    "ok", true,
                    "accionEjecutada", "CHECK_OUT",
                    "mensaje", "Check-out completado para " + r.getNombre()
                            + (r.getNumeroHabitacion() != null ? ". Hab. " + r.getNumeroHabitacion() + " enviada a Limpieza." : "."),
                    "reserva", r.toRecord(),
                    "evento", evento,
                    "resumen", construirResumen()
            ));
        }

            return ResponseEntity.badRequest().body(Map.of("error", "Acción no soportada: " + accionEjecutar));
        }
    }

    @GetMapping("/resumen")
    public Map<String, Object> obtenerResumen() {
        return construirResumen();
    }

    /** Bitácora limpia: conserva únicamente el último escaneo QR aceptado por cada reserva. */
    @GetMapping("/historial")
    public List<EventoQrEntity> obtenerHistorial() {
        List<EventoQrEntity> todos = eventoQrRepo.findTop200ByOrderByCreadoEnDesc();
        Map<String, EventoQrEntity> ultimoPorReserva = new LinkedHashMap<>();
        for (EventoQrEntity ev : todos) {
            if (ev.getCodigoReserva() != null) {
                ultimoPorReserva.putIfAbsent(ev.getCodigoReserva().toUpperCase(), ev);
            }
        }
        return new ArrayList<>(ultimoPorReserva.values());
    }

    private Map<String, Object> construirResumen() {
        LocalDate hoy = LocalDate.now(clock);
        LocalDateTime inicioDia = hoy.atStartOfDay();
        LocalDateTime finDia = hoy.atTime(23, 59, 59);

        List<ReservaEntity> activas = reservaRepo.findAll().stream()
                .filter(r -> !"Cancelada".equalsIgnoreCase(r.getEstado()))
                .toList();

        List<ReservaEntity> enCasa = activas.stream()
                .filter(r -> "CHECKED_IN".equalsIgnoreCase(r.getEstadoEstadia()))
                .toList();

        long alojadosPersonas = enCasa.stream()
                .mapToLong(r -> r.getHuespedes() > 0 ? r.getHuespedes() : 1)
                .sum();

        long esperadosLlegadaHoy = activas.stream().filter(r -> hoy.equals(r.getFechaEntrada())).count();
        long pendientesLlegadaHoy = activas.stream()
                .filter(r -> hoy.equals(r.getFechaEntrada()) && "PENDIENTE".equalsIgnoreCase(r.getEstadoEstadia()))
                .count();
        long esperadosSalidaHoy = activas.stream().filter(r -> hoy.equals(r.getFechaSalida())).count();
        long pendientesSalidaHoy = activas.stream()
                .filter(r -> hoy.equals(r.getFechaSalida()) && "CHECKED_IN".equalsIgnoreCase(r.getEstadoEstadia()))
                .count();

        long checkinsHoy = eventoQrRepo.countByTipoEventoAndCreadoEnBetween("CHECK_IN", inicioDia, finDia);
        long checkoutsHoy = eventoQrRepo.countByTipoEventoAndCreadoEnBetween("CHECK_OUT", inicioDia, finDia);
        long totalHistoricoCheckins = eventoQrRepo.countByTipoEvento("CHECK_IN");
        long totalHistoricoCheckouts = eventoQrRepo.countByTipoEvento("CHECK_OUT");

        List<Map<String, Object>> enCasaLista = enCasa.stream().map(r -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("codigo", r.getCodigo());
            m.put("nombre", r.getNombre());
            m.put("dni", r.getDni());
            m.put("tipoHabitacion", r.getTipoHabitacion());
            m.put("numeroHabitacion", r.getNumeroHabitacion());
            m.put("huespedes", r.getHuespedes() > 0 ? r.getHuespedes() : 1);
            m.put("fechaSalida", r.getFechaSalida());
            m.put("checkinRealEn", r.getCheckinRealEn());
            m.put("qrToken", r.getQrToken());
            return m;
        }).toList();

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("fecha", hoy.toString());
        out.put("checkinsHoy", checkinsHoy);
        out.put("checkoutsHoy", checkoutsHoy);
        out.put("esperadosLlegadaHoy", esperadosLlegadaHoy);
        out.put("pendientesLlegadaHoy", pendientesLlegadaHoy);
        out.put("esperadosSalidaHoy", esperadosSalidaHoy);
        out.put("pendientesSalidaHoy", pendientesSalidaHoy);
        out.put("alojadosActualesReservas", enCasa.size());
        out.put("alojadosActualesPersonas", alojadosPersonas);
        out.put("totalHistoricoCheckins", totalHistoricoCheckins);
        out.put("totalHistoricoCheckouts", totalHistoricoCheckouts);
        out.put("enCasaLista", enCasaLista);
        return out;
    }

    private Map<String, Object> construirPasePublico(ReservaEntity r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("codigo", r.getCodigo());
        m.put("qrToken", r.getQrToken());
        m.put("qrPayload", "TAMPUR:V1:" + r.getCodigo() + ":" + r.getQrToken());
        m.put("nombre", r.getNombre());
        m.put("dniEnmascarado", enmascararDocumento(r.getDni()));
        m.put("documentoVerificado", Boolean.TRUE.equals(r.getDocumentoVerificado()));
        m.put("tipoHabitacion", r.getTipoHabitacion());
        m.put("numeroHabitacion", r.getNumeroHabitacion());
        m.put("huespedes", r.getHuespedes() > 0 ? r.getHuespedes() : 1);
        m.put("fechaEntrada", r.getFechaEntrada());
        m.put("fechaSalida", r.getFechaSalida());
        m.put("noches", r.getNoches());
        m.put("total", r.getTotal());
        m.put("estado", r.getEstado());
        m.put("estadoEstadia", r.getEstadoEstadia());
        m.put("checkinRealEn", r.getCheckinRealEn());
        m.put("checkoutRealEn", r.getCheckoutRealEn());
        return m;
    }

    private String enmascararDocumento(String dni) {
        if (dni == null || dni.length() <= 4) return "****";
        return "*".repeat(dni.length() - 4) + dni.substring(dni.length() - 4);
    }

    private void actualizarEstadoHabitacion(String idHabitacion, String nuevoEstado) {
        if (idHabitacion == null || idHabitacion.isBlank()) return;
        habitacionRepo.findById(idHabitacion.trim().toUpperCase()).ifPresent(h -> {
            h.setEstado(nuevoEstado);
            habitacionRepo.save(h);
        });
    }

    private String asignarPrimeraHabitacionDisponible(String tipo) {
        if (tipo == null) return null;
        return habitacionRepo.findByTipo(tipo).stream()
                .filter(h -> "Libre".equalsIgnoreCase(h.getEstado()))
                .sorted(Comparator.comparingInt(HabitacionEntity::getPisoSeguro)
                        .thenComparingInt(HabitacionEntity::getNumeroSeguro))
                .map(HabitacionEntity::getId)
                .findFirst()
                .orElse(null);
    }

    private void bloquearLimpiezaMientrasOcupada(String idHabitacion, LocalDate fecha) {
        if (idHabitacion == null || idHabitacion.isBlank()) return;
        String clave = fecha + "_" + idHabitacion.trim().toUpperCase();
        limpiezaRepo.findById(clave).ifPresent(item -> {
            if (!item.isLimpiada()) {
                item.setEstadoFlujo("bloqueada");
                item.setHoraInicio(null);
                item.setHoraFin(null);
                item.setActualizadoEn(LocalDateTime.now(clock));
                limpiezaRepo.save(item);
            }
        });
    }

    private void programarLimpiezaUrgente(String idHabitacion, LocalDate fecha) {
        if (idHabitacion == null || idHabitacion.isBlank()) return;
        String idHab = idHabitacion.trim().toUpperCase();
        int numero = habitacionRepo.findById(idHab)
                .map(HabitacionEntity::getNumeroSeguro)
                .orElseGet(() -> {
                    try { return Integer.parseInt(idHab); } catch (Exception e) { return 100; }
                });
        String clave = fecha + "_" + idHab;
        LimpiezaDiariaEntity item = limpiezaRepo.findById(clave)
                .orElseGet(() -> new LimpiezaDiariaEntity(clave, fecha, idHab, numero));
        item.setLimpiada(false);
        item.setEstadoFlujo("pendiente");
        item.setHoraInicio(null);
        item.setHoraFin(null);
        item.setActualizadoEn(LocalDateTime.now(clock));
        limpiezaRepo.save(item);
    }
}
