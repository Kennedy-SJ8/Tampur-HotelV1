package com.hoteltampur.reservas.service.decolecta;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hoteltampur.reservas.service.DecolectaService.DecolectaException;
import com.hoteltampur.shared.port.DocumentoLookupProvider;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Stream;

@Component
public class DecolectaDniProvider implements DocumentoLookupProvider {

    private static final String ENDPOINT = "https://api.decolecta.com/v1/reniec/dni?numero=";
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(8))
            .build();

    public DecolectaDniProvider(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @Override
    public boolean soporta(String tipoDocumento, String numeroLimpio) {
        boolean tipoOk = tipoDocumento == null || tipoDocumento.isBlank() || "DNI".equalsIgnoreCase(tipoDocumento);
        return tipoOk && numeroLimpio != null && numeroLimpio.matches("^\\d{8}$");
    }

    @Override
    public String tipo() {
        return "DNI";
    }

    @Override
    public Map<String, Object> consultar(String numeroLimpio, String apiKey) {
        try {
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(ENDPOINT + numeroLimpio))
                    .timeout(Duration.ofSeconds(10))
                    .header("Accept", "application/json")
                    .header("Authorization", "Bearer " + apiKey)
                    .GET()
                    .build();

            HttpResponse<String> res = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            validarEstadoHttp(res.statusCode(), "DNI", numeroLimpio);

            Map<String, Object> raw = objectMapper.readValue(res.body(), new TypeReference<>() {});
            String nombres = firstNonBlank(raw, "first_name", "nombres");
            String paterno = firstNonBlank(raw, "first_last_name", "apellidoPaterno", "apellido_paterno");
            String materno = firstNonBlank(raw, "second_last_name", "apellidoMaterno", "apellido_materno");
            String armado = String.join(" ", Stream.of(nombres, paterno, materno).filter(s -> !s.isBlank()).toList()).trim();
            String nombreCompleto = !armado.isBlank() ? armado : firstNonBlank(raw, "full_name", "nombre", "nombreCompleto");

            if (nombreCompleto.isBlank()) {
                throw new DecolectaException(404, "No se encontraron datos válidos para el DNI " + numeroLimpio + ".");
            }

            Map<String, Object> out = new LinkedHashMap<>();
            out.put("verificado", true);
            out.put("fuente", "RENIEC (Decolecta)");
            out.put("tipoDocumento", "DNI");
            String docNum = firstNonBlank(raw, "document_number", "numeroDocumento");
            out.put("numero", docNum.isBlank() ? numeroLimpio : docNum);
            out.put("nombres", nombres);
            out.put("apellidoPaterno", paterno);
            out.put("apellidoMaterno", materno);
            out.put("nombreCompleto", nombreCompleto);
            return out;
        } catch (DecolectaException e) {
            throw e;
        } catch (Exception e) {
            throw new DecolectaException(502, "No se pudo conectar con RENIEC (Decolecta).");
        }
    }

    static void validarEstadoHttp(int status, String tipo, String numero) {
        if (status == 404 || status == 422) {
            throw new DecolectaException(404, "No se encontraron datos para el " + tipo + " " + numero + ".");
        }
        if (status == 401 || status == 403) {
            throw new DecolectaException(502, "Token de Decolecta inválido o sin permisos.");
        }
        if (status == 429) {
            throw new DecolectaException(429, "Límite de consultas Decolecta alcanzado temporalmente.");
        }
        if (status >= 400) {
            throw new DecolectaException(502, "Error consultando el servicio Decolecta.");
        }
    }

    static String firstNonBlank(Map<String, Object> map, String... keys) {
        if (map == null) return "";
        for (String key : keys) {
            Object val = map.get(key);
            if (val != null && !val.toString().trim().isBlank()) {
                return val.toString().trim();
            }
        }
        return "";
    }
}
