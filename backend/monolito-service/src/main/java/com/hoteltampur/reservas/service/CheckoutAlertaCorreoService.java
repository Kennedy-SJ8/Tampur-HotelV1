package com.hoteltampur.reservas.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hoteltampur.reservas.model.ReservaEntity;
import com.hoteltampur.shared.port.NotificacionCheckoutPort;
import com.hoteltampur.shared.util.HtmlSanitizer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * SRP: Envía por correo (Brevo) la alerta de vencimiento próximo de Check-out
 * a recepción (con botón directo de WhatsApp al huésped para solicitar desocupación
 * o ofrecer días adicionales) y opcionalmente una cortesía al huésped.
 */
@Service
public class CheckoutAlertaCorreoService implements NotificacionCheckoutPort {

    private static final Logger log = LoggerFactory.getLogger(CheckoutAlertaCorreoService.class);
    private static final String FROM_EMAIL = "kennedyjacay17@gmail.com";
    private static final String FROM_NAME = "Hotel Támpur";
    private static final String WHATSAPP_RECEPCION = "920 755 995";

    private final String apiKey;
    private final String publicUrl;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    public CheckoutAlertaCorreoService(@Value("${BREVO_API_KEY:${SENDGRID_API_KEY:}}") String apiKey,
                                       @Value("${app.public-url:https://hotel-tampur.vercel.app}") String publicUrl,
                                       ObjectMapper objectMapper,
                                       Clock clock) {
        this.apiKey = apiKey != null ? apiKey.trim() : "";
        this.publicUrl = publicUrl != null ? publicUrl.trim().replaceAll("/+$", "") : "https://hotel-tampur.vercel.app";
        this.objectMapper = objectMapper;
        this.clock = clock;
    }

    @Override
    public boolean enviarAlertaCheckoutProximo(ReservaEntity reserva,
                                               List<String> destinatariosRecepcion,
                                               boolean enviarTambienAlHuesped) {
        if (reserva == null || destinatariosRecepcion == null || destinatariosRecepcion.isEmpty()) {
            return false;
        }
        if (apiKey.isBlank()) {
            log.warn("BREVO_API_KEY no configurado; no se envía alerta de check-out para {}", reserva.getCodigo());
            return false;
        }

        LocalDate hoy = LocalDate.now(clock);
        boolean vencido = reserva.getFechaSalida() != null && reserva.getFechaSalida().isBefore(hoy);
        String hab = (reserva.getNumeroHabitacion() != null && !reserva.getNumeroHabitacion().isBlank())
                ? "Hab. #" + reserva.getNumeroHabitacion()
                : reserva.getTipoHabitacion();

        String asuntoRecepcion = (vencido ? "Check-out VENCIDO" : "Check-out por vencer hoy")
                + " · " + hab + " (" + reserva.getNombre() + ") · Hotel Támpur";

        boolean enviadoAlguno = false;
        String htmlRecepcion = construirHtmlRecepcion(reserva, hab, vencido);
        for (String correoDestino : destinatariosRecepcion) {
            if (correoDestino == null || correoDestino.isBlank()) continue;
            try {
                enviar(correoDestino.trim(), asuntoRecepcion, htmlRecepcion);
                enviadoAlguno = true;
                log.info("Alerta de check-out enviada a recepción ({}) para reserva {}", correoDestino, reserva.getCodigo());
            } catch (Exception e) {
                log.warn("No se pudo enviar alerta de check-out a {} para {}: {}", correoDestino, reserva.getCodigo(), e.getMessage());
            }
        }

        if (enviarTambienAlHuesped && reserva.getCorreo() != null && !reserva.getCorreo().isBlank()) {
            try {
                String asuntoHuesped = "Recordatorio de Check-out · ¿Desea extender su estadía? · Hotel Támpur";
                enviar(reserva.getCorreo().trim(), asuntoHuesped, construirHtmlHuesped(reserva, hab));
                log.info("Recordatorio cortés de check-out enviado al huésped ({}) para {}", reserva.getCorreo(), reserva.getCodigo());
            } catch (Exception e) {
                log.warn("No se pudo enviar recordatorio de check-out al huésped {}: {}", reserva.getCodigo(), e.getMessage());
            }
        }

        return enviadoAlguno;
    }

    private void enviar(String para, String asunto, String html) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("sender", Map.of("email", FROM_EMAIL, "name", FROM_NAME));
        body.put("to", List.of(Map.of("email", para)));
        body.put("subject", asunto);
        body.put("htmlContent", html);

        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create("https://api.brevo.com/v3/smtp/email"))
                .timeout(Duration.ofSeconds(15))
                .header("accept", "application/json")
                .header("api-key", apiKey)
                .header("content-type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)))
                .build();

        HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() >= 400) {
            throw new RuntimeException("Brevo " + response.statusCode() + ": " + response.body());
        }
    }

    private String construirUrlWhatsappHuesped(ReservaEntity r, String hab) {
        String tel = r.getTelefono() == null ? "" : r.getTelefono().replaceAll("[^0-9+]", "");
        if (tel.isBlank()) return "";
        String digitos = tel.replace("+", "");
        if (!tel.startsWith("+") && digitos.length() == 9 && digitos.startsWith("9")) {
            digitos = "51" + digitos;
        }
        if (digitos.length() < 8) return "";

        LocalDate hoy = LocalDate.now(clock);
        String estadoSalida;
        if (r.getFechaSalida() != null && r.getFechaSalida().isBefore(hoy)) {
            long dias = Math.max(1, ChronoUnit.DAYS.between(r.getFechaSalida(), hoy));
            estadoSalida = "Salida programada: " + r.getFechaSalida()
                    + " (vencida hace " + dias + (dias == 1 ? " día)" : " días)");
        } else if (r.getFechaSalida() != null && r.getFechaSalida().equals(hoy)) {
            estadoSalida = "Salida programada: HOY (" + r.getFechaSalida() + ")";
        } else {
            estadoSalida = "Salida programada: " + r.getFechaSalida();
        }

        String tipoDoc = (r.getTipoDocumento() != null && !r.getTipoDocumento().isBlank()) ? r.getTipoDocumento() : "DNI";
        String metodo = (r.getMetodoPago() != null && !r.getMetodoPago().isBlank()) ? r.getMetodoPago().toUpperCase() : "EFECTIVO";
        String habDetalle = (r.getNumeroHabitacion() != null && !r.getNumeroHabitacion().isBlank())
                ? r.getTipoHabitacion() + " · Hab. #" + r.getNumeroHabitacion()
                : hab;
        String nochesTxt = r.getNoches() + (r.getNoches() == 1 ? " noche" : " noches");

        String msg = "Hola *" + r.getNombre() + "*, le saludamos de Recepción de *Hotel Támpur*.\n\n"
                + "Le escribimos respecto a su estadía con el siguiente detalle:\n"
                + "• *Reserva:* " + r.getCodigo() + "\n"
                + "• *Huésped:* " + r.getNombre() + " (" + tipoDoc + ": " + r.getDni() + ")\n"
                + "• *Habitación:* " + habDetalle + "\n"
                + "• *Ingreso:* " + r.getFechaEntrada() + "\n"
                + "• *" + estadoSalida + "*\n"
                + "• *Estadía:* " + nochesTxt + " · *Total:* S/ " + String.format(Locale.US, "%.2f", r.getTotal()) + " (" + metodo + ")\n\n"
                + "¿Podría confirmarnos si ya desocupará la habitación o si desea *extender su estadía por días adicionales*? "
                + "Quedamos atentos para coordinarlo de inmediato. ¡Muchas gracias!";
        return "https://wa.me/" + digitos + "?text=" + URLEncoder.encode(msg, StandardCharsets.UTF_8);
    }

    private String construirHtmlRecepcion(ReservaEntity r, String hab, boolean vencido) {
        String colorCabecera = vencido ? "#9f1239" : "#b45309";
        String badgeTexto = vencido ? "CHECK-OUT VENCIDO · ACCIÓN INMEDIATA" : "CHECK-OUT POR VENCER HOY";
        String waUrl = construirUrlWhatsappHuesped(r, hab);
        String botonWa = waUrl.isBlank()
                ? ""
                : "<a href=\"" + HtmlSanitizer.escape(waUrl) + "\" style=\"display:inline-block;padding:12px 22px;background:#16a34a;color:#fff;text-decoration:none;border-radius:999px;font-weight:bold;font-size:14px;margin:6px\">Escribir al huésped por WhatsApp</a>";

        return """
                <html>
                  <body style="font-family:Arial,sans-serif;color:#1e293b;margin:0;padding:0;background:#f4f7f5">
                    <div style="max-width:580px;margin:20px auto;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;background:#fff">
                      <div style="background:%s;color:#fff;padding:22px">
                        <div style="font-size:11px;letter-spacing:1.2px;font-weight:bold;opacity:.9;text-transform:uppercase">%s</div>
                        <h1 style="margin:6px 0 0;font-size:20px">%s · %s</h1>
                        <p style="margin:6px 0 0;opacity:.92;font-size:13px">Coordine con el huésped la salida o consulte si desea quedarse días adicionales.</p>
                      </div>
                      <div style="padding:24px">
                        <div style="background:#fffbeb;border:1px solid #f59e0b;border-radius:10px;padding:14px 16px;margin-bottom:18px;font-size:13px;color:#78350f">
                          <b>Acción recomendada en recepción:</b> comuníquese con el huésped para confirmar si entregará la habitación hoy o si desea <b>extender su estadía</b> (puede ampliar días directamente desde <b>Monitorear reservas → + Extender</b>).
                        </div>
                        <table style="width:100%%;border-collapse:collapse;font-size:14px">
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#64748b">Código reserva</td><td style="padding:8px;border-bottom:1px solid #eee"><b>%s</b></td></tr>
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#64748b">Habitación</td><td style="padding:8px;border-bottom:1px solid #eee"><b>%s</b> (%s)</td></tr>
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#64748b">Huésped</td><td style="padding:8px;border-bottom:1px solid #eee"><b>%s</b> (%s: %s)</td></tr>
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#64748b">Teléfono / Correo</td><td style="padding:8px;border-bottom:1px solid #eee">%s · %s</td></tr>
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#64748b">Estadía actual</td><td style="padding:8px;border-bottom:1px solid #eee">%s → <b>%s</b> (%d noches)</td></tr>
                          <tr><td style="padding:8px;color:#64748b">Total actual</td><td style="padding:8px"><b>S/ %.2f</b></td></tr>
                        </table>
                        <div style="text-align:center;margin-top:22px">
                          %s
                          <a href="%s" style="display:inline-block;padding:12px 22px;background:#092c20;color:#fff;text-decoration:none;border-radius:999px;font-weight:bold;font-size:14px;margin:6px">Abrir Panel de Recepción</a>
                        </div>
                      </div>
                    </div>
                  </body>
                </html>
                """.formatted(
                colorCabecera,
                badgeTexto,
                HtmlSanitizer.escape(hab),
                HtmlSanitizer.escape(r.getNombre()),
                HtmlSanitizer.escape(r.getCodigo()),
                HtmlSanitizer.escape(hab),
                HtmlSanitizer.escape(r.getTipoHabitacion()),
                HtmlSanitizer.escape(r.getNombre()),
                HtmlSanitizer.escape(r.getTipoDocumento() != null ? r.getTipoDocumento() : "DNI"),
                HtmlSanitizer.escape(r.getDni()),
                HtmlSanitizer.escape(r.getTelefono() != null && !r.getTelefono().isBlank() ? r.getTelefono() : "Sin teléfono"),
                HtmlSanitizer.escape(r.getCorreo() != null && !r.getCorreo().isBlank() ? r.getCorreo() : "Sin correo"),
                HtmlSanitizer.escape(String.valueOf(r.getFechaEntrada())),
                HtmlSanitizer.escape(String.valueOf(r.getFechaSalida())),
                r.getNoches(),
                r.getTotal(),
                botonWa,
                HtmlSanitizer.escape(publicUrl)
        );
    }

    private String construirHtmlHuesped(ReservaEntity r, String hab) {
        return """
                <html>
                  <body style="font-family:Arial,sans-serif;color:#24302b;margin:0;padding:0;background:#f6f2ea">
                    <div style="max-width:560px;margin:20px auto;border:1px solid #e3ded2;border-radius:12px;overflow:hidden;background:#fff">
                      <div style="background:#092c20;color:#fff;padding:22px">
                        <h1 style="margin:0;font-size:20px">Hotel Támpur</h1>
                        <p style="margin:4px 0 0;opacity:.85;font-size:13px">Recordatorio de Check-out · San Mateo, Huarochirí</p>
                      </div>
                      <div style="padding:24px">
                        <p style="font-size:14px">Hola <b>%s</b>,</p>
                        <p style="font-size:14px;color:#33413b">Esperamos que esté disfrutando su estadía en <b>%s</b> (reserva <b>%s</b>).</p>
                        <p style="font-size:14px;color:#33413b">Le recordamos amablemente que su fecha de salida está programada para hoy (<b>%s</b>). Si desea <b>extender su estadía por días adicionales</b> o coordinar su Check-out, por favor avise en recepción o escríbanos por WhatsApp.</p>
                        <div style="text-align:center;margin:20px 0">
                          <a href="https://wa.me/51920755995" style="display:inline-block;padding:12px 24px;background:#059669;color:#fff;text-decoration:none;border-radius:999px;font-weight:bold;font-size:14px">Coordinar en Recepción · WhatsApp %s</a>
                        </div>
                        <p style="font-size:12px;color:#6b756f">Muchas gracias por elegir Hotel Támpur.</p>
                      </div>
                    </div>
                  </body>
                </html>
                """.formatted(
                HtmlSanitizer.escape(r.getNombre()),
                HtmlSanitizer.escape(hab),
                HtmlSanitizer.escape(r.getCodigo()),
                HtmlSanitizer.escape(String.valueOf(r.getFechaSalida())),
                WHATSAPP_RECEPCION
        );
    }
}
