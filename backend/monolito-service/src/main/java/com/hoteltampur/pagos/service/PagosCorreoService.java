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

    private final String apiKey;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    public PagosCorreoService(@Value("${BREVO_API_KEY:${SENDGRID_API_KEY:}}") String apiKey,
                              ObjectMapper objectMapper) {
        this.apiKey = apiKey != null ? apiKey.trim() : "";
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
            String titulo = "APROBADO".equalsIgnoreCase(estadoPago) ? "Pago aprobado" : "Comprobante recibido";
            enviar(correo, titulo + " - Reserva " + codigoReserva + " · Hotel Támpur",
                    contenidoHtml(nombre, codigoReserva, voucher, metodo, monto, titulo));
            log.info("Correo de pago enviado a {}", correo);
        } catch (Exception e) {
            log.warn("No se pudo enviar el correo de pago {}: {}", codigoReserva, e.getMessage());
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

    private String contenidoHtml(String nombre, String codigoReserva, String voucher,
                                 String metodo, Double monto, String titulo) {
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
                        <h2 style="margin:0 0 14px;color:#092c20;font-size:17px">Registro de pago</h2>
                        <p style="font-size:14px">Hola <b>%s</b>,</p>
                        <table style="width:100%%;border-collapse:collapse;font-size:14px">
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#6b756f">Código de reserva</td><td style="padding:8px;border-bottom:1px solid #eee"><b>%s</b></td></tr>
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#6b756f">Voucher</td><td style="padding:8px;border-bottom:1px solid #eee"><b>%s</b></td></tr>
                          <tr><td style="padding:8px;border-bottom:1px solid #eee;color:#6b756f">Método</td><td style="padding:8px;border-bottom:1px solid #eee">%s</td></tr>
                          <tr><td style="padding:8px;color:#6b756f">Monto</td><td style="padding:8px"><b>S/ %.2f</b></td></tr>
                        </table>
                        <p style="font-size:13px;color:#6b756f;margin-top:16px">Check-in: 1:00 p.m. · Check-out: 12:00 p.m.<br>WhatsApp: 943 370 504</p>
                      </div>
                    </div>
                  </body>
                </html>
                """.formatted(
                HtmlSanitizer.escape(titulo),
                huesped,
                HtmlSanitizer.escape(codigoReserva),
                HtmlSanitizer.escape(voucher),
                HtmlSanitizer.escape(metodo),
                total
        );
    }
}
