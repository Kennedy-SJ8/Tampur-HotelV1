package com.hoteltampur.reservas.service;

import com.hoteltampur.backoffice.model.UsuarioAdminEntity;
import com.hoteltampur.backoffice.repository.UsuarioAdminRepository;
import com.hoteltampur.reservas.model.ReservaEntity;
import com.hoteltampur.reservas.repository.ReservaRepository;
import com.hoteltampur.shared.port.NotificacionCheckoutPort;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

/**
 * SRP: Detecta estadías activas cuyo Check-out está por vencer hoy (o vencido)
 * y envía una única alerta por correo a recepción para solicitar desocupación
 * o consultar si el huésped desea extender su estadía.
 */
@Service
public class CheckoutAlertaScheduler {

    private static final Logger log = LoggerFactory.getLogger(CheckoutAlertaScheduler.class);

    private final ReservaRepository reservaRepo;
    private final UsuarioAdminRepository usuarioAdminRepo;
    private final NotificacionCheckoutPort notificacionCheckoutPort;
    private final Clock clock;
    private final String notifyEmail;
    private final int alertaHora;

    public CheckoutAlertaScheduler(ReservaRepository reservaRepo,
                                   UsuarioAdminRepository usuarioAdminRepo,
                                   NotificacionCheckoutPort notificacionCheckoutPort,
                                   Clock clock,
                                   @Value("${hotel.notify-email:kennedyjacay17@gmail.com}") String notifyEmail,
                                   @Value("${hotel.checkout.alerta-hora:10}") int alertaHora) {
        this.reservaRepo = reservaRepo;
        this.usuarioAdminRepo = usuarioAdminRepo;
        this.notificacionCheckoutPort = notificacionCheckoutPort;
        this.clock = clock;
        this.notifyEmail = (notifyEmail != null && !notifyEmail.isBlank()) ? notifyEmail.trim() : "kennedyjacay17@gmail.com";
        this.alertaHora = Math.max(0, Math.min(23, alertaHora));
    }

    /**
     * Revisa automáticamente cada 15 min (configurable) si hay habitaciones ocupadas
     * cuyo check-out vence hoy (a partir de la hora configurada, por defecto 10:00 a.m. hora Perú)
     * o que ya se encuentran vencidas.
     */
    @Scheduled(fixedDelayString = "${hotel.checkout.frecuencia-ms:900000}", initialDelay = 60000)
    @Transactional
    public void verificarCheckoutsProximosAutomatico() {
        LocalDateTime ahora = LocalDateTime.now(clock);
        LocalDate hoy = ahora.toLocalDate();
        List<ReservaEntity> candidatas = reservaRepo.findPendientesAlertaCheckout(hoy);
        if (candidatas.isEmpty()) return;

        List<String> destinatarios = resolverDestinatariosRecepcion();
        int enviadas = 0;
        for (ReservaEntity r : candidatas) {
            boolean vencida = r.getFechaSalida() != null && r.getFechaSalida().isBefore(hoy);
            if (!vencida && ahora.getHour() < alertaHora) {
                continue;
            }
            if (notificacionCheckoutPort.enviarAlertaCheckoutProximo(r, destinatarios, true)) {
                r.setAlertaCheckoutEnviadaEn(ahora);
                reservaRepo.save(r);
                enviadas++;
            }
        }
        if (enviadas > 0) {
            log.info("Scheduler Check-out: {} alerta(s) enviadas a recepción ({}).", enviadas, destinatarios);
        }
    }

    @Transactional
    public Map<String, Object> ejecutarRevisionManual(boolean incluirHuesped) {
        LocalDateTime ahora = LocalDateTime.now(clock);
        LocalDate hoy = ahora.toLocalDate();
        List<ReservaEntity> candidatas = reservaRepo.findPendientesAlertaCheckout(hoy);
        List<String> destinatarios = resolverDestinatariosRecepcion();
        List<String> codigosEnviados = new ArrayList<>();

        for (ReservaEntity r : candidatas) {
            if (notificacionCheckoutPort.enviarAlertaCheckoutProximo(r, destinatarios, incluirHuesped)) {
                r.setAlertaCheckoutEnviadaEn(ahora);
                reservaRepo.save(r);
                codigosEnviados.add(r.getCodigo());
            }
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("pendientesEncontradas", candidatas.size());
        out.put("alertasEnviadas", codigosEnviados.size());
        out.put("codigos", codigosEnviados);
        out.put("destinatarios", destinatarios);
        return out;
    }

    @Transactional
    public ResponseEntity<?> enviarAlertaIndividual(String codigo, boolean incluirHuesped) {
        Optional<ReservaEntity> opt = reservaRepo.findByCodigoIgnoreCase(codigo);
        if (opt.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        ReservaEntity r = opt.get();
        if ("Cancelada".equalsIgnoreCase(r.getEstado()) || "CHECKED_OUT".equalsIgnoreCase(r.getEstadoEstadia())) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                    "error", "No se puede enviar alerta de Check-out para una reserva cancelada o ya finalizada."
            ));
        }
        List<String> destinatarios = resolverDestinatariosRecepcion();
        boolean ok = notificacionCheckoutPort.enviarAlertaCheckoutProximo(r, destinatarios, incluirHuesped);
        if (!ok) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(Map.of(
                    "error", "No se pudo enviar el correo en este momento. Verifique la configuración del servicio de correo."
            ));
        }
        r.setAlertaCheckoutEnviadaEn(LocalDateTime.now(clock));
        reservaRepo.save(r);
        return ResponseEntity.ok(Map.of(
                "ok", true,
                "mensaje", "Alerta de vencimiento de Check-out enviada al correo de recepción"
                        + (incluirHuesped && r.getCorreo() != null && !r.getCorreo().isBlank() ? " y copia cortés al huésped." : "."),
                "destinatarios", destinatarios,
                "reserva", r.toRecord()
        ));
    }

    private List<String> resolverDestinatariosRecepcion() {
        Set<String> correos = new LinkedHashSet<>();
        if (notifyEmail != null && notifyEmail.contains("@")) {
            correos.add(notifyEmail.toLowerCase());
        }
        try {
            for (UsuarioAdminEntity u : usuarioAdminRepo.findAll()) {
                if (!u.isActivo()) continue;
                String rol = u.getRol() == null ? "" : u.getRol().trim().toUpperCase();
                if (!"SUPERADMIN".equals(rol) && !"RECEPCION".equals(rol)) continue;
                if (u.getCorreo() != null && u.getCorreo().contains("@")) {
                    correos.add(u.getCorreo().trim().toLowerCase());
                }
            }
        } catch (Exception e) {
            log.warn("No se pudieron consultar correos de operadores admin: {}", e.getMessage());
        }
        return new ArrayList<>(correos);
    }
}
