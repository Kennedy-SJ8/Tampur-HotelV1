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

@Component
public class DecolectaRucProvider implements DocumentoLookupProvider {

    private static final String ENDPOINT = "https://api.decolecta.com/v1/sunat/ruc?numero=";
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(8))
            .build();

    public DecolectaRucProvider(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @Override
    public boolean soporta(String tipoDocumento, String numeroLimpio) {
        boolean tipoOk = tipoDocumento == null || tipoDocumento.isBlank() || "RUC".equalsIgnoreCase(tipoDocumento);
        return tipoOk && numeroLimpio != null && numeroLimpio.matches("^\\d{11}$");
    }

    @Override
    public String tipo() {
        return "RUC";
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
            DecolectaDniProvider.validarEstadoHttp(res.statusCode(), "RUC", numeroLimpio);

            Map<String, Object> raw = objectMapper.readValue(res.body(), new TypeReference<>() {});
            String razonSocial = DecolectaDniProvider.firstNonBlank(raw, "razon_social", "razonSocial", "nombre");
            if (razonSocial.isBlank()) {
                throw new DecolectaException(404, "No se encontraron datos válidos para el RUC " + numeroLimpio + ".");
            }

            Map<String, Object> out = new LinkedHashMap<>();
            out.put("verificado", true);
            out.put("fuente", "SUNAT (Decolecta)");
            out.put("tipoDocumento", "RUC");
            String docNum = DecolectaDniProvider.firstNonBlank(raw, "numero_documento", "numeroDocumento");
            out.put("numero", docNum.isBlank() ? numeroLimpio : docNum);
            out.put("razonSocial", razonSocial);
            out.put("nombreCompleto", razonSocial);
            out.put("estado", DecolectaDniProvider.firstNonBlank(raw, "estado"));
            out.put("condicion", DecolectaDniProvider.firstNonBlank(raw, "condicion"));
            out.put("direccion", DecolectaDniProvider.firstNonBlank(raw, "direccion"));
            out.put("ubigeo", DecolectaDniProvider.firstNonBlank(raw, "ubigeo"));
            return out;
        } catch (DecolectaException e) {
            throw e;
        } catch (Exception e) {
            throw new DecolectaException(502, "No se pudo conectar con SUNAT (Decolecta).");
        }
    }
}
