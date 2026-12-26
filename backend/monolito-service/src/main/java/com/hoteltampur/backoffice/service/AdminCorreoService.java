package com.hoteltampur.backoffice.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hoteltampur.shared.util.HtmlSanitizer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * SRP: Envía correos de recuperación de contraseña de operadores del Backoffice vía Brevo API.
 */
@Service
public class AdminCorreoService {

    private static final Logger log = LoggerFactory.getLogger(AdminCorreoService.class);
    private static final String FROM_EMAIL = "kennedyjacay17@gmail.com";
    private static final String FROM_NAME = "Hotel Támpur · Seguridad";

    private final String apiKey;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    public AdminCorreoService(@Value("${BREVO_API_KEY:${SENDGRID_API_KEY:}}") String apiKey,
                              ObjectMapper objectMapper) {
        this.apiKey = apiKey != null ? apiKey.trim() : "";
        this.objectMapper = objectMapper;
    }

    public boolean enviarCodigoRecuperacion(String correoDestino, String nombre, String usuario, String codigo6) {
        if (correoDestino == null || correoDestino.isBlank()) return false;
        if (apiKey.isBlank()) {
            log.warn("BREVO_API_KEY no configurado; no se puede enviar código de recuperación a {}", correoDestino);
            throw new IllegalStateException("El servicio de correo (BREVO_API_KEY) no está configurado en el servidor.");
        }
        try {
            String html = """
                    <html>
                      <body style="font-family:Arial,sans-serif;color:#0b1914;margin:0;padding:0;background:#f6f8f6">
                        <div style="max-width:520px;margin:24px auto;border:1px solid #d8e2dc;border-radius:16px;overflow:hidden;background:#ffffff">
                          <div style="background:#092c20;color:#ffffff;padding:24px">
                            <h1 style="margin:0;font-size:20px">Recuperación de contraseña</h1>
                            <p style="margin:4px 0 0;color:#a7f3d0;font-size:13px">Hotel Támpur · Panel Administrativo</p>
                          </div>
                          <div style="padding:26px">
                            <p style="font-size:14px;margin-top:0">Hola <b>%s</b> (usuario: <b>%s</b>),</p>
                            <p style="font-size:14px;color:#475569;line-height:1.55">
                              Recibimos una solicitud para restablecer tu contraseña de acceso al panel de Hotel Támpur.
                              Ingresa el siguiente código de verificación en la ventana de recuperación:
                            </p>
                            <div style="margin:22px 0;padding:18px;border-radius:14px;background:#ecfdf5;border:1.5px dashed #059669;text-align:center">
                              <span style="display:block;font-size:11px;text-transform:uppercase;letter-spacing:1.4px;color:#047857;margin-bottom:6px">Código de verificación (válido por 15 min)</span>
                              <b style="font-size:32px;letter-spacing:8px;color:#092c20">%s</b>
                            </div>
                            <p style="font-size:12px;color:#64748b;margin-bottom:0">
                              Si no solicitaste este cambio, puedes ignorar este correo de forma segura. Tu contraseña actual seguirá funcionando.
                            </p>
                          </div>
                        </div>
                      </body>
                    </html>
                    """.formatted(
                    HtmlSanitizer.escape(nombre != null ? nombre : usuario),
                    HtmlSanitizer.escape(usuario),
                    HtmlSanitizer.escape(codigo6)
            );

            Map<String, Object> body = new HashMap<>();
            body.put("sender", Map.of("email", FROM_EMAIL, "name", FROM_NAME));
            body.put("to", List.of(Map.of("email", correoDestino.trim())));
            body.put("subject", "Código de recuperación (" + codigo6 + ") · Hotel Támpur");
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
                throw new RuntimeException("Error Brevo " + response.statusCode());
            }
            log.info("Código de recuperación enviado a {} para usuario {}", correoDestino, usuario);
            return true;
        } catch (IllegalStateException ex) {
            throw ex;
        } catch (Exception e) {
            log.warn("No se pudo enviar correo de recuperación a {}: {}", correoDestino, e.getMessage());
            throw new IllegalStateException("No se pudo enviar el correo de recuperación. Intente nuevamente.");
        }
    }
}
