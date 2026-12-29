package com.hoteltampur.pagos.service;

import com.hoteltampur.backoffice.service.AuditLogService;
import com.hoteltampur.pagos.controller.PagosController.Pago;
import com.hoteltampur.pagos.controller.PagosController.PagoDetalle;
import com.hoteltampur.pagos.controller.PagosController.PagoRequest;
import com.hoteltampur.pagos.model.PagoEntity;
import com.hoteltampur.pagos.repository.PagoRepository;
import com.hoteltampur.pagos.strategy.MetodoPagoStrategy;
import com.hoteltampur.reservas.model.ReservaEntity;
import com.hoteltampur.reservas.repository.ReservaRepository;
import com.hoteltampur.reservas.service.DisponibilidadService;
import com.hoteltampur.shared.port.NotificacionPagoPort;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * SRP + OCP + DIP: Procesa pagos Yape/Plin/Efectivo/Tarjeta, almacena comprobante visual,
 * notifica al recepcionista para verificación manual y soporta webhook automático por monto exacto.
 */
@Service
public class PagoService {

    private static final Logger log = LoggerFactory.getLogger(PagoService.class);
    private static final int MAX_VOUCHER_IMG_LEN = 650_000;
    private static final Pattern PATRON_MONTO = Pattern.compile("(?i)S/?\\.?\\s*(\\d+(?:[.,]\\d{1,2})?)");
    private static final Pattern PATRON_CODIGO = Pattern.compile("(?i)(TMP-[A-Z0-9]{6})");

    private final PagoRepository pagoRepo;
    private final ReservaRepository reservaRepo;
    private final DisponibilidadService disponibilidadService;
    private final List<MetodoPagoStrategy> estrategias;
    private final NotificacionPagoPort notificacionPagoPort;
    private final AuditLogService auditLogService;
    private final Clock clock;
    private final String webhookSecret;
    private final ConcurrentHashMap<String, Object> pagoLocks = new ConcurrentHashMap<>();

    private Object lockForReserva(String codigo) {
        return pagoLocks.computeIfAbsent(codigo == null ? "" : codigo.trim().toUpperCase(), k -> new Object());
    }

    public PagoService(PagoRepository pagoRepo,
                       ReservaRepository reservaRepo,
                       DisponibilidadService disponibilidadService,
                       List<MetodoPagoStrategy> estrategias,
                       NotificacionPagoPort notificacionPagoPort,
                       AuditLogService auditLogService,
                       Clock clock,
                       @Value("${pagos.webhook-secret:}") String webhookSecret) {
        this.pagoRepo = pagoRepo;
        this.reservaRepo = reservaRepo;
        this.disponibilidadService = disponibilidadService;
        this.estrategias = estrategias;
        this.notificacionPagoPort = notificacionPagoPort;
        this.auditLogService = auditLogService;
        this.clock = clock;
        this.webhookSecret = webhookSecret != null ? webhookSecret.trim() : "";
    }

    @Transactional
    public Pago procesar(PagoRequest r) {
        if (r == null || r.codigoReserva() == null || r.codigoReserva().isBlank()) {
            throw new IllegalArgumentException("El código de reserva es obligatorio.");
        }

        ReservaEntity reserva = reservaRepo.findByCodigoIgnoreCase(r.codigoReserva().trim())
                .orElseThrow(() -> new IllegalArgumentException("La reserva indicada no existe."));

        synchronized (lockForReserva(reserva.getCodigo())) {
            Optional<PagoEntity> pagoExistente = pagoRepo.findTopByCodigoReservaIgnoreCaseOrderByCreadoEnDesc(reserva.getCodigo());
            if (pagoExistente.isPresent() && !"RECHAZADO".equalsIgnoreCase(pagoExistente.get().getEstado())) {
                return toPagoRecord(pagoExistente.get());
            }

            String metodo = (r.metodo() == null || r.metodo().isBlank())
                    ? "efectivo" : r.metodo().trim().toLowerCase();

        MetodoPagoStrategy estrategia = estrategias.stream()
                .filter(e -> e.soporta(metodo))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("Método de pago no soportado: " + metodo));

        String estado = estrategia.determinarEstado(r.voucherUrl());
        String id = UUID.randomUUID().toString();
        String voucher = "VCH-" + id.substring(0, 8).toUpperCase();
        double montoVerificado = reserva.getTotal();

        PagoEntity entity = new PagoEntity(id, reserva.getCodigo(), metodo, estado, voucher, montoVerificado);
        if (r.numeroOperacion() != null && !r.numeroOperacion().isBlank()) {
            entity.setNumeroOperacion(r.numeroOperacion().trim().substring(0, Math.min(r.numeroOperacion().trim().length(), 40)));
        }

        boolean tieneCaptura = false;
        if (r.voucherImagen() != null && !r.voucherImagen().isBlank()) {
            String img = r.voucherImagen().trim();
            if (!img.startsWith("data:image/")) {
                throw new IllegalArgumentException("Formato de comprobante inválido (solo imágenes).");
            }
            if (img.length() > MAX_VOUCHER_IMG_LEN) {
                throw new IllegalArgumentException("La imagen del comprobante es demasiado pesada. Intente nuevamente.");
            }
            entity.setVoucherImagen(img);
            tieneCaptura = true;
        }
        pagoRepo.save(entity);

        String correo = reserva.getCorreo() != null ? reserva.getCorreo() : r.correo();
        String nombre = reserva.getNombre() != null ? reserva.getNombre() : r.nombre();

        if (estrategia.requiereCorreoInmediato()) {
            notificacionPagoPort.enviarConfirmacionPago(correo, nombre, reserva.getCodigo(), voucher, metodo, montoVerificado, estado);
        }

        // Si el cliente reportó pago por Yape, Plin, Transferencia o Interbancaria (CCI), alertar a Recepción
        if ("yape".equals(metodo) || "plin".equals(metodo)
                || "transferencia".equals(metodo) || "interbancaria".equals(metodo)) {
            notificacionPagoPort.enviarAlertaRecepcionPagoReportado(
                    reserva.getCodigo(),
                    reserva.getNombre(),
                    reserva.getDni(),
                    reserva.getTelefono(),
                    correo,
                    reserva.getTipoHabitacion(),
                    reserva.getNumeroHabitacion(),
                    metodo,
                    montoVerificado,
                    voucher,
                    entity.getNumeroOperacion(),
                    tieneCaptura
            );
        }

            return toPagoRecord(entity);
        }
    }

    @Transactional
    public PagoDetalle verificarPago(String pagoId, boolean aprobar, String operador, String ip) {
        PagoEntity pagoInicial = pagoRepo.findById(pagoId)
                .orElseThrow(() -> new IllegalArgumentException("Pago no encontrado."));

        synchronized (lockForReserva(pagoInicial.getCodigoReserva())) {
            PagoEntity pago = pagoRepo.findById(pagoId)
                    .orElseThrow(() -> new IllegalArgumentException("Pago no encontrado."));

            Optional<ReservaEntity> resOpt = reservaRepo.findByCodigoIgnoreCase(pago.getCodigoReserva());
            if (resOpt.isPresent()) {
                String estQr = resOpt.get().getEstadoEstadia() == null ? "PENDIENTE" : resOpt.get().getEstadoEstadia().toUpperCase();
                if ("CHECKED_IN".equals(estQr) || "CHECKED_OUT".equals(estQr)) {
                    throw new IllegalStateException("La reserva " + resOpt.get().getCodigo()
                            + " ya fue escaneada por QR (" + estQr + ") y no puede volver a confirmarse ni rechazarse.");
                }
            }

            boolean yaAprobado = "APROBADO".equalsIgnoreCase(pago.getEstado()) || "APROBADO_AUTO".equalsIgnoreCase(pago.getEstado());
            boolean yaRechazado = "RECHAZADO".equalsIgnoreCase(pago.getEstado());
            if (aprobar && yaAprobado) {
                throw new IllegalStateException("Este pago ya fue aprobado anteriormente por "
                        + (pago.getVerificadoPor() != null ? pago.getVerificadoPor() : "recepción") + ".");
            }
            if (!aprobar && yaRechazado) {
                throw new IllegalStateException("Este pago ya fue rechazado y la reserva ya está cancelada.");
            }

            pago.setEstado(aprobar ? "APROBADO" : "RECHAZADO");
            pago.setVerificadoPor(operador);
            pago.setVerificadoEn(LocalDateTime.now(clock));
            pagoRepo.save(pago);

            resOpt.ifPresent(reserva -> {
                if (aprobar) {
                    reserva.setEstado("Confirmada");
                    if ("CANCELADA".equalsIgnoreCase(reserva.getEstadoEstadia())
                            || "RECHAZADA".equalsIgnoreCase(reserva.getEstadoEstadia())) {
                        reserva.setEstadoEstadia("PENDIENTE");
                    }
                    reservaRepo.save(reserva);
                    auditLogService.registrarActual("PAGO_APROBADO", "reservas/" + reserva.getCodigo(),
                            String.format("%s S/ %.2f verificado (%s)", pago.getMetodo().toUpperCase(),
                                    pago.getMonto() != null ? pago.getMonto() : 0.0, pago.getVoucher()), ip);
                    notificacionPagoPort.enviarConfirmacionPago(
                            reserva.getCorreo(), reserva.getNombre(), reserva.getCodigo(),
                            pago.getVoucher(), pago.getMetodo(), pago.getMonto(), "APROBADO"
                    );
                } else {
                    reserva.setEstado("Cancelada");
                    reserva.setEstadoEstadia("CANCELADA");
                    disponibilidadService.liberarFechasDeReserva(reserva.getCodigo());
                    reservaRepo.save(reserva);
                    auditLogService.registrarActual("PAGO_RECHAZADO", "reservas/" + reserva.getCodigo(),
                            String.format("%s S/ %.2f rechazado (%s) - Reserva cancelada", pago.getMetodo().toUpperCase(),
                                    pago.getMonto() != null ? pago.getMonto() : 0.0, pago.getVoucher()), ip);
                }
            });

            return toPagoDetalle(pago);
        }
    }

    /**
     * Webhook opcional para auto-confirmar desde MacroDroid / Google Apps Script cuando el monto coincide exactamente.
     */
    @Transactional
    public Map<String, Object> procesarWebhookBilletera(String app, Double montoParam, String texto,
                                                        String remitente, String secretRecibido, String ip) {
        if (webhookSecret.isBlank()) {
            throw new IllegalArgumentException("WEBHOOK_BILLETERA_SECRET no configurado en el servidor.");
        }
        if (secretRecibido == null || !MessageDigest.isEqual(
                webhookSecret.getBytes(StandardCharsets.UTF_8),
                secretRecibido.trim().getBytes(StandardCharsets.UTF_8))) {
            throw new SecurityException("Webhook secret inválido.");
        }

        Double monto = montoParam;
        if (monto == null && texto != null) {
            Matcher m = PATRON_MONTO.matcher(texto);
            if (m.find()) {
                monto = Double.parseDouble(m.group(1).replace(",", "."));
            }
        }
        if (monto == null || monto <= 0) {
            throw new IllegalArgumentException("No se pudo extraer un monto válido de la notificación.");
        }

        String codigoMencionado = null;
        if (texto != null) {
            Matcher mc = PATRON_CODIGO.matcher(texto);
            if (mc.find()) codigoMencionado = mc.group(1).toUpperCase();
        }

        LocalDateTime limite = LocalDateTime.now(clock).minusHours(2);
        List<PagoEntity> pendientes = pagoRepo.findByEstadoIgnoreCaseOrderByCreadoEnDesc("PENDIENTE_VOUCHER").stream()
                .filter(p -> p.getCreadoEn() == null || p.getCreadoEn().isAfter(limite))
                .toList();

        final double montoFinal = monto;
        final String codFinal = codigoMencionado;

        List<PagoEntity> coincidencias = pendientes.stream()
                .filter(p -> p.getMonto() != null && Math.abs(p.getMonto() - montoFinal) < 0.01)
                .filter(p -> codFinal == null || codFinal.equalsIgnoreCase(p.getCodigoReserva()))
                .toList();

        if (coincidencias.isEmpty()) {
            return Map.of("confirmado", false, "mensaje", "Sin pago pendiente coincidente para S/ " + montoFinal);
        }

        PagoEntity elegido = coincidencias.get(0);
        elegido.setEstado("APROBADO_AUTO");
        elegido.setVerificadoPor("AUTO_" + (app != null ? app.toUpperCase() : "BILLETERA"));
        elegido.setVerificadoEn(LocalDateTime.now(clock));
        pagoRepo.save(elegido);

        reservaRepo.findByCodigoIgnoreCase(elegido.getCodigoReserva()).ifPresent(reserva -> {
            reserva.setEstado("Confirmada");
            reservaRepo.save(reserva);
            auditLogService.registrar("SISTEMA_WEBHOOK", "AUTO", "PAGO_AUTO_CONFIRMADO",
                    "reservas/" + reserva.getCodigo(),
                    String.format("Abono %s S/ %.2f de %s", app, montoFinal, remitente != null ? remitente : "cliente"), ip);
            notificacionPagoPort.enviarConfirmacionPago(
                    reserva.getCorreo(), reserva.getNombre(), reserva.getCodigo(),
                    elegido.getVoucher(), elegido.getMetodo(), elegido.getMonto(), "APROBADO_AUTO"
            );
        });

        log.info("Pago {} auto-confirmado por webhook {} (S/ {})", elegido.getVoucher(), app, montoFinal);
        return Map.of("confirmado", true, "codigoReserva", elegido.getCodigoReserva(), "voucher", elegido.getVoucher(), "monto", montoFinal);
    }

    public Optional<Pago> buscarPorId(String id) {
        return pagoRepo.findById(id).map(this::toPagoRecord);
    }

    public Optional<PagoDetalle> buscarDetallePorReserva(String codigoReserva) {
        return pagoRepo.findTopByCodigoReservaIgnoreCaseOrderByCreadoEnDesc(codigoReserva).map(this::toPagoDetalle);
    }

    public List<Pago> listarRecientes() {
        return pagoRepo.findTop100ByOrderByCreadoEnDesc().stream().map(this::toPagoRecord).toList();
    }

    private Pago toPagoRecord(PagoEntity e) {
        return new Pago(e.getId(), e.getCodigoReserva(), e.getMetodo(), e.getEstado(),
                e.getVoucher(), e.getMonto(), e.getNumeroOperacion(),
                e.getVoucherImagen() != null && !e.getVoucherImagen().isBlank(),
                e.getVerificadoPor(), e.getVerificadoEn(), e.getCreadoEn());
    }

    private PagoDetalle toPagoDetalle(PagoEntity e) {
        return new PagoDetalle(e.getId(), e.getCodigoReserva(), e.getMetodo(), e.getEstado(),
                e.getVoucher(), e.getMonto(), e.getNumeroOperacion(), e.getVoucherImagen(),
                e.getVerificadoPor(), e.getVerificadoEn(), e.getCreadoEn());
    }
}
