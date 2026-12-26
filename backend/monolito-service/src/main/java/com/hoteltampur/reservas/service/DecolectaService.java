package com.hoteltampur.reservas.service;

import com.hoteltampur.shared.port.DocumentoLookupProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * SRP + OCP + DIP: Orquesta rate-limit, caché Caffeine y delegación a DocumentoLookupProvider.
 */
@Service
public class DecolectaService {

    private static final long RATE_WINDOW_MS = 60_000L;
    private static final int RATE_MAX_REQ = 25;

    private static class RateCounter {
        int count;
        long resetAt;
        RateCounter(int count, long resetAt) {
            this.count = count;
            this.resetAt = resetAt;
        }
    }

    public static class DecolectaException extends RuntimeException {
        private final int status;
        public DecolectaException(int status, String message) {
            super(message);
            this.status = status;
        }
        public int getStatus() { return status; }
    }

    private final String apiKey;
    private final List<DocumentoLookupProvider> providers;
    private final CacheManager cacheManager;
    private final ConcurrentHashMap<String, RateCounter> rateLimits = new ConcurrentHashMap<>();

    public DecolectaService(@Value("${decolecta.api-key:}") String apiKey,
                            List<DocumentoLookupProvider> providers,
                            CacheManager cacheManager) {
        this.apiKey = apiKey != null ? apiKey.trim() : "";
        this.providers = providers;
        this.cacheManager = cacheManager;
    }

    public boolean estaConfigurado() {
        return !apiKey.isBlank();
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> consultarDocumento(String documento, String tipoSolicitado, String clientIp) {
        validarRateLimit(clientIp);

        if (apiKey.isBlank()) {
            throw new DecolectaException(503, "Consulta DNI/RUC no configurada en el servidor (falta DECOLECTA_API_KEY).");
        }

        String limpio = documento == null ? "" : documento.replaceAll("\\D", "");
        String tipo = tipoSolicitado == null ? "" : tipoSolicitado.trim().toUpperCase();

        DocumentoLookupProvider provider = providers.stream()
                .filter(p -> p.soporta(tipo, limpio))
                .findFirst()
                .orElseThrow(() -> new DecolectaException(400, "Ingrese un DNI de 8 dígitos o un RUC de 11 dígitos."));

        String cacheKey = provider.tipo() + ":" + limpio;
        Cache cache = cacheManager.getCache("decolectaDocs");
        if (cache != null) {
            Map<String, Object> cached = cache.get(cacheKey, Map.class);
            if (cached != null) {
                Map<String, Object> hit = new LinkedHashMap<>(cached);
                hit.put("cached", true);
                return hit;
            }
        }

        Map<String, Object> resultado = provider.consultar(limpio, apiKey);
        if (cache != null) {
            cache.put(cacheKey, resultado);
        }
        return resultado;
    }

    private void validarRateLimit(String ip) {
        String key = (ip == null || ip.isBlank()) ? "unknown" : ip;
        long now = System.currentTimeMillis();
        RateCounter counter = rateLimits.compute(key, (k, existing) -> {
            if (existing == null || now > existing.resetAt) {
                return new RateCounter(1, now + RATE_WINDOW_MS);
            }
            existing.count++;
            return existing;
        });
        if (counter.count > RATE_MAX_REQ) {
            throw new DecolectaException(429, "Demasiadas consultas. Intente nuevamente en un minuto.");
        }
    }
}
