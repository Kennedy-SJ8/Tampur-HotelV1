package com.hoteltampur.reservas.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hoteltampur.reservas.model.Reserva;
import com.hoteltampur.shared.port.NotificacionReservaPort;
import com.hoteltampur.shared.util.HtmlSanitizer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Service
public class ReservasCorreoService implements NotificacionReservaPort {

    private static final Logger log = LoggerFactory.getLogger(ReservasCorreoService.class);
    private static final String FROM_EMAIL = "kennedyjacay17@gmail.com";
    private static final String FROM_NAME = "Hotel Támpur";

    private final String apiKey;
    private final String publicUrl;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    public ReservasCorreoService(@Value("${BREVO_API_KEY:${SENDGRID_API_KEY:}}") String apiKey,
                                 @Value("${app.public-url:}") String publicUrl,
                                 ObjectMapper objectMapper) {
        this.apiKey = apiKey != null ? apiKey.trim() : "";
        this.publicUrl = publicUrl != null ? publicUrl.trim().replaceAll("/+$", "") : "";
        this.objectMapper = objectMapper;
    }

    @Override
    @Async("emailTaskExecutor")
    public void enviarConfirmacionReserva(Reserva r) {
        if (r == null || r.correo() == null || r.correo().isBlank()) return;
        if (apiKey.isBlank()) {
            log.warn("BREVO_API_KEY no configurado; no se envía correo a {}", r.correo());
            return;
        }
        try {
            enviar(r.correo(), "Tu Pase QR y confirmación " + r.codigo() + " · Hotel Támpur", contenidoHtml(r));
            log.info("Correo de confirmación con Pase QR enviado a {}", r.correo());
        } catch (Exception e) {
            log.warn("No se pudo enviar el correo de {}: {}", r.codigo(), e.getMessage());
        }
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

    private String contenidoHtml(Reserva r) {
        String qrToken = r.qrToken() != null ? r.qrToken() : r.codigo();
        String qrData = "TAMPUR:V1:" + r.codigo() + ":" + qrToken;
        String qrImgUrl = "https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=8&data="
                + URLEncoder.encode(qrData, StandardCharsets.UTF_8);
        String linkPase = publicUrl.isBlank()
                ? ""
                : "<p style=\"margin:12px 0 0\"><a href=\"" + HtmlSanitizer.escape(publicUrl + "/?pase=" + qrToken)
                  + "\" style=\"display:inline-block;padding:10px 18px;background:#092c20;color:#fff;text-decoration:none;border-radius:99px;font-size:13px;font-weight:bold\">Abrir mi Pase Digital QR</a></p>";

        return """
                <html>
                  <body style="font-family:Arial,sans-serif;color:#24302b;margin:0;padding:0;background:#f6f2ea">
                    <div style="max-width:560px;margin:20px auto;border:1px solid #e3ded2;border-radius:12px;overflow:hidden;background:#fff">
                      <div style="background:#092c20;color:#fff;padding:22px">
                        <h1 style="margin:0;font-size:20px">Hotel Támpur</h1>
                        <p style="margin:4px 0 0;opacity:.85;font-size:13px">San Mateo · Huarochirí · Lima (3,200 msnm)</p>
                      </div>
                      <div style="padding:24px">
                        <h2 style="margin:0 0 14px;color:#059669;font-size:17px">¡Tu reserva está registrada!</h2>
                        <p style="font-size:14px">Hola <b>%s</b>,</p>
                        <p style="font-size:13px;color:#55665e">Presenta este <b>Código QR único</b> en recepción para tu Check-in y Check-out rápido:</p>
                        <div style="text-align:center;background:#f6f8f6;border:1px dashed #059669;border-radius:12px;padding:16px;margin:16px 0">
                          <img src="%s" alt="QR Check-in Hotel Támpur" width="180" height="180" style="display:block;margin:0 auto;border-radius:8px;background:#fff;padding:6px">
                          <p style="margin:10px 0 0;font-size:15px;font-weight:bold;color:#092c20;letter-spacing:1px">%s</p>
                          %s
                        </div>
                        <table style="width:100%%;border-collapse:collapse;font-size:14px">
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#6b756f">Habitación</td><td style="padding:8px;border-bottom:1px solid #eee">%s %s</td></tr>
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#6b756f">Check-in</td><td style="padding:8px;border-bottom:1px solid #eee">%s (1:00 p.m.)</td></tr>
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#6b756f">Check-out</td><td style="padding:8px;border-bottom:1px solid #eee">%s (12:00 p.m.)</td></tr>
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#6b756f">Noches</td><td style="padding:8px;border-bottom:1px solid #eee">%d</td></tr>
                          <tr><td style="padding:8px;color:#6b756f">Total</td><td style="padding:8px"><b>S/ %.2f</b></td></tr>
                        </table>
                        <p style="font-size:13px;color:#6b756f;margin-top:16px">
                          Ubicación: Magnolias 197, San Mateo, Huarochirí, Lima.<br>
                          WhatsApp: 943 370 504
                        </p>
                      </div>
                    </div>
                  </body>
                </html>
                """.formatted(
                HtmlSanitizer.escape(r.nombre()),
                qrImgUrl,
                HtmlSanitizer.escape(r.codigo()),
                linkPase,
                HtmlSanitizer.escape(r.tipoHabitacion()),
                r.numeroHabitacion() != null ? "(Hab. " + HtmlSanitizer.escape(r.numeroHabitacion()) + ")" : "",
                HtmlSanitizer.escape(String.valueOf(r.fechaEntrada())),
                HtmlSanitizer.escape(String.valueOf(r.fechaSalida())),
                r.noches(),
                r.total()
        );
    }
}
