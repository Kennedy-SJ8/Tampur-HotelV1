package com.hoteltampur.pagos.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hoteltampur.shared.port.NotificacionPagoPort;
import com.hoteltampur.shared.util.HtmlSanitizer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Service
public class PagosCorreoService implements NotificacionPagoPort {

    private static final Logger log = LoggerFactory.getLogger(PagosCorreoService.class);
    private static final String FROM_EMAIL = "kennedyjacay17@gmail.com";
    private static final String FROM_NAME = "Hotel Támpur";
    private static final String NUMERO_BILLETERA = "920 755 995";

    private final String apiKey;
    private final String notifyEmail;
    private final String publicUrl;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    public PagosCorreoService(@Value("${BREVO_API_KEY:${SENDGRID_API_KEY:}}") String apiKey,
                              @Value("${hotel.notify-email:kennedyjacay17@gmail.com}") String notifyEmail,
                              @Value("${app.public-url:https://hotel-tampur.vercel.app}") String publicUrl,
                              ObjectMapper objectMapper) {
        this.apiKey = apiKey != null ? apiKey.trim() : "";
        this.notifyEmail = (notifyEmail != null && !notifyEmail.isBlank()) ? notifyEmail.trim() : FROM_EMAIL;
        this.publicUrl = publicUrl != null ? publicUrl.trim().replaceAll("/+$", "") : "https://hotel-tampur.vercel.app";
        this.objectMapper = objectMapper;
    }

    @Override
    @Async("emailTaskExecutor")
    public void enviarConfirmacionPago(String correo, String nombre, String codigoReserva,
                                       String voucher, String metodo, Double monto, String estadoPago) {
        if (correo == null || correo.isBlank()) return;
        if (apiKey.isBlank()) {
            log.warn("BREVO_API_KEY no configurado; no se envía correo a {}", correo);
            return;
        }
        try {
            boolean aprobado = "APROBADO".equalsIgnoreCase(estadoPago) || "APROBADO_AUTO".equalsIgnoreCase(estadoPago);
            boolean esBanco = "transferencia".equalsIgnoreCase(metodo) || "interbancaria".equalsIgnoreCase(metodo);
            String titulo = aprobado ? "Pago aprobado · Reserva confirmada" : "Comprobante recibido · En verificación";
            String mensaje = aprobado
                    ? "Recepción verificó tu pago exitosamente. Tu reserva ya está <b>CONFIRMADA</b>."
                    : (esBanco
                        ? "Hemos recibido tu constancia de <b>" + formatearMetodo(metodo) + "</b>. Recepción validará el abono en cuenta bancaria y recibirás tu confirmación."
                        : "Hemos recibido tu comprobante de pago al <b>" + NUMERO_BILLETERA + "</b>. Recepción lo verificará en unos minutos y recibirás tu confirmación.");
            enviar(correo, titulo + " - " + codigoReserva + " · Hotel Támpur",
                    contenidoHtmlCliente(nombre, codigoReserva, voucher, formatearMetodo(metodo), monto, titulo, mensaje));
            log.info("Correo de pago ({}) enviado a {}", estadoPago, correo);
        } catch (Exception e) {
            log.warn("No se pudo enviar el correo de pago {}: {}", codigoReserva, e.getMessage());
        }
    }

    @Override
    @Async("emailTaskExecutor")
    public void enviarAlertaRecepcionPagoReportado(String codigoReserva, String nombreHuesped, String dni,
                                                   String telefono, String correoHuesped, String tipoHabitacion,
                                                   String numeroHabitacion, String metodo, Double monto,
                                                   String voucher, String numeroOperacion, boolean tieneCaptura) {
        if (apiKey.isBlank()) {
            log.warn("BREVO_API_KEY no configurado; no se envía alerta de pago a recepción.");
            return;
        }
        try {
            String metUp = formatearMetodo(metodo);
            String asunto = String.format("Pago reportado (%s S/ %.2f) · %s · Hotel Támpur",
                    metUp, monto != null ? monto : 0.0, codigoReserva);
            String html = contenidoHtmlRecepcion(codigoReserva, nombreHuesped, dni, telefono, correoHuesped,
                    tipoHabitacion, numeroHabitacion, metUp, monto, voucher, numeroOperacion, tieneCaptura);
            enviar(notifyEmail, asunto, html);
            log.info("Alerta de pago reportado enviada a recepción ({}) para reserva {}", notifyEmail, codigoReserva);
        } catch (Exception e) {
            log.warn("No se pudo enviar alerta de pago a recepción: {}", e.getMessage());
        }
    }

    private String formatearMetodo(String metodo) {
        if (metodo == null) return "PAGO DIGITAL";
        return switch (metodo.trim().toLowerCase()) {
            case "yape" -> "YAPE";
            case "plin" -> "PLIN";
            case "transferencia" -> "TRANSFERENCIA BANCARIA";
            case "interbancaria" -> "INTERBANCARIA (CCI)";
            case "efectivo" -> "EFECTIVO";
            default -> metodo.trim().toUpperCase();
        };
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

    private String contenidoHtmlCliente(String nombre, String codigoReserva, String voucher,
                                        String metodo, Double monto, String titulo, String mensaje) {
        double total = monto != null ? monto : 0.0;
        String huesped = (nombre != null && !nombre.isBlank()) ? HtmlSanitizer.escape(nombre) : "huésped";
        return """
                <html>
                  <body style="font-family:Arial,sans-serif;color:#24302b;margin:0;padding:0;background:#f6f2ea">
                    <div style="max-width:560px;margin:20px auto;border:1px solid #e3ded2;border-radius:12px;overflow:hidden;background:#fff">
                      <div style="background:#059669;color:#fff;padding:22px">
                        <h1 style="margin:0;font-size:20px">%s</h1>
                        <p style="margin:4px 0 0;opacity:.9;font-size:13px">Hotel Támpur · San Mateo, Huarochirí</p>
                      </div>
                      <div style="padding:24px">
                        <p style="font-size:14px">Hola <b>%s</b>,</p>
                        <p style="font-size:14px;color:#33413b">%s</p>
                        <table style="width:100%%;border-collapse:collapse;font-size:14px;margin-top:14px">
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#6b756f">Código de reserva</td><td style="padding:8px;border-bottom:1px solid #eee"><b>%s</b></td></tr>
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#6b756f">Voucher interno</td><td style="padding:8px;border-bottom:1px solid #eee"><b>%s</b></td></tr>
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#6b756f">Método</td><td style="padding:8px;border-bottom:1px solid #eee">%s</td></tr>
                          <tr><td style="padding:8px;color:#6b756f">Monto</td><td style="padding:8px"><b>S/ %.2f</b></td></tr>
                        </table>
                        <p style="font-size:13px;color:#6b756f;margin-top:16px">Recepción 24 horas · Presenta tu Pase Digital QR al llegar.<br>WhatsApp recepción: 943 370 504</p>
                      </div>
                    </div>
                  </body>
                </html>
                """.formatted(
                HtmlSanitizer.escape(titulo),
                huesped,
                mensaje,
                HtmlSanitizer.escape(codigoReserva),
                HtmlSanitizer.escape(voucher),
                HtmlSanitizer.escape(metodo != null ? metodo.toUpperCase() : ""),
                total
        );
    }

    private String contenidoHtmlRecepcion(String codigoReserva, String nombreHuesped, String dni,
                                          String telefono, String correoHuesped, String tipoHabitacion,
                                          String numeroHabitacion, String metodo, Double monto,
                                          String voucher, String numeroOperacion, boolean tieneCaptura) {
        double total = monto != null ? monto : 0.0;
        String opTxt = (numeroOperacion != null && !numeroOperacion.isBlank()) ? HtmlSanitizer.escape(numeroOperacion) : "No indicado";
        String capTxt = tieneCaptura ? "Sí (ver foto en Panel Admin)" : "No adjuntó captura";
        return """
                <html>
                  <body style="font-family:Arial,sans-serif;color:#1e293b;margin:0;padding:0;background:#f4f7f5">
                    <div style="max-width:580px;margin:20px auto;border:1px solid #d1fae5;border-radius:14px;overflow:hidden;background:#fff">
                      <div style="background:#092c20;color:#fff;padding:22px">
                        <h1 style="margin:0;font-size:19px">🔔 Nuevo pago reportado por cliente</h1>
                        <p style="margin:6px 0 0;color:#6ee7b7;font-size:13px">Verifica el abono en Yape / Plin (%s) y aprueba en el Panel Admin</p>
                      </div>
                      <div style="padding:24px">
                        <div style="background:#ecfdf5;border:1px solid #10b981;border-radius:10px;padding:14px 16px;margin-bottom:18px">
                          <div style="font-size:12px;color:#047857;text-transform:uppercase;font-weight:bold">Monto a verificar en %s (%s)</div>
                          <div style="font-size:26px;font-weight:bold;color:#092c20;margin-top:4px">S/ %.2f</div>
                        </div>
                        <table style="width:100%%;border-collapse:collapse;font-size:14px">
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#64748b">Reserva</td><td style="padding:8px;border-bottom:1px solid #eee"><b>%s</b></td></tr>
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#64748b">Huésped</td><td style="padding:8px;border-bottom:1px solid #eee"><b>%s</b> (Doc: %s)</td></tr>
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#64748b">Contacto</td><td style="padding:8px;border-bottom:1px solid #eee">%s · %s</td></tr>
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#64748b">Habitación</td><td style="padding:8px;border-bottom:1px solid #eee">%s %s</td></tr>
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#64748b">N° Operación / Ref.</td><td style="padding:8px;border-bottom:1px solid #eee"><b>%s</b></td></tr>
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#64748b">Voucher sistema</td><td style="padding:8px;border-bottom:1px solid #eee">%s</td></tr>
                          <tr><td style="padding:8px;color:#64748b">Captura adjunta</td><td style="padding:8px"><b>%s</b></td></tr>
                        </table>
                        <div style="text-align:center;margin-top:22px">
                          <a href="%s" style="display:inline-block;padding:12px 24px;background:#059669;color:#fff;text-decoration:none;border-radius:999px;font-weight:bold;font-size:14px">Ir al Panel Admin y Confirmar Pago</a>
                        </div>
                      </div>
                    </div>
                  </body>
                </html>
                """.formatted(
                NUMERO_BILLETERA,
                HtmlSanitizer.escape(metodo),
                NUMERO_BILLETERA,
                total,
                HtmlSanitizer.escape(codigoReserva),
                HtmlSanitizer.escape(nombreHuesped),
                HtmlSanitizer.escape(dni),
                HtmlSanitizer.escape(telefono != null && !telefono.isBlank() ? telefono : "Sin teléfono"),
                HtmlSanitizer.escape(correoHuesped != null ? correoHuesped : "Sin correo"),
                HtmlSanitizer.escape(tipoHabitacion),
                numeroHabitacion != null && !numeroHabitacion.isBlank() ? "(Hab. " + HtmlSanitizer.escape(numeroHabitacion) + ")" : "",
                opTxt,
                HtmlSanitizer.escape(voucher),
                capTxt,
                HtmlSanitizer.escape(publicUrl)
        );
    }
}
