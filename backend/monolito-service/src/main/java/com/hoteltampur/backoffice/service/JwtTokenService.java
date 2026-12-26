package com.hoteltampur.backoffice.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * SRP: Emisión, verificación y revocación de tokens JWT estándar RFC 7519 (HS256)
 * con soporte para Access Token (2h) y Refresh Token (24h).
 */
@Service
public class JwtTokenService {

    private static final long ACCESS_TTL_SEC = 2L * 60 * 60;      // 2 horas
    private static final long REFRESH_TTL_SEC = 24L * 60 * 60;    // 24 horas
    private static final String HEADER_B64 = Base64.getUrlEncoder().withoutPadding()
            .encodeToString("{\"alg\":\"HS256\",\"typ\":\"JWT\"}".getBytes(StandardCharsets.UTF_8));

    public record JwtClaims(String usuario, String rol, String nombre, String tipo, String jti, long exp) {}

    private final byte[] signingKey;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final Set<String> revokedJtis = ConcurrentHashMap.newKeySet();

    public JwtTokenService(@Value("${admin.token-secret:}") String tokenSecret,
                           @Value("${admin.clave:tampur-fallback-secret}") String adminClave,
                           ObjectMapper objectMapper,
                           Clock clock) {
        String base = (tokenSecret != null && !tokenSecret.isBlank())
                ? tokenSecret.trim()
                : ("tampur-jwt-hs256::" + adminClave);
        this.signingKey = sha256(base.getBytes(StandardCharsets.UTF_8));
        this.objectMapper = objectMapper;
        this.clock = clock;
    }

    public String generarAccessToken(String usuario, String rol, String nombre) {
        return firmar(usuario, rol, nombre, "access", ACCESS_TTL_SEC);
    }

    public String generarRefreshToken(String usuario, String rol, String nombre) {
        return firmar(usuario, rol, nombre, "refresh", REFRESH_TTL_SEC);
    }

    public Optional<JwtClaims> validar(String token, String tipoEsperado) {
        if (token == null || token.isBlank()) return Optional.empty();
        String[] parts = token.split("\\.");
        if (parts.length != 3) return Optional.empty();

        String signingInput = parts[0] + "." + parts[1];
        String expectedSig = hmacSha256(signingInput);
        if (!MessageDigest.isEqual(
                expectedSig.getBytes(StandardCharsets.UTF_8),
                parts[2].getBytes(StandardCharsets.UTF_8))) {
            return Optional.empty();
        }

        try {
            byte[] payloadBytes = Base64.getUrlDecoder().decode(parts[1]);
            Map<String, Object> claims = objectMapper.readValue(payloadBytes, new TypeReference<>() {});
            String sub = str(claims.get("sub"));
            String role = str(claims.get("role"));
            String nombre = str(claims.get("nombre"));
            String type = str(claims.get("type"));
            String jti = str(claims.get("jti"));
            long exp = claims.get("exp") instanceof Number n ? n.longValue() : 0L;

            long nowSec = clock.millis() / 1000L;
            if (sub.isBlank() || role.isBlank() || exp <= nowSec) return Optional.empty();
            if (tipoEsperado != null && !tipoEsperado.equals(type)) return Optional.empty();
            if (!jti.isBlank() && revokedJtis.contains(jti)) return Optional.empty();

            return Optional.of(new JwtClaims(sub, role, nombre, type, jti, exp));
        } catch (Exception e) {
            return Optional.empty();
        }
    }

    public void revocar(String token) {
        validar(token, null).ifPresent(c -> {
            if (c.jti() != null && !c.jti().isBlank()) {
                revokedJtis.add(c.jti());
            }
        });
    }

    private String firmar(String usuario, String rol, String nombre, String tipo, long ttlSec) {
        long nowSec = clock.millis() / 1000L;
        long expSec = nowSec + ttlSec;
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("sub", usuario);
        payload.put("role", rol);
        payload.put("nombre", nombre != null ? nombre : usuario);
        payload.put("type", tipo);
        payload.put("iat", nowSec);
        payload.put("exp", expSec);
        payload.put("jti", UUID.randomUUID().toString().replace("-", ""));

        try {
            String payloadB64 = Base64.getUrlEncoder().withoutPadding()
                    .encodeToString(objectMapper.writeValueAsBytes(payload));
            String signingInput = HEADER_B64 + "." + payloadB64;
            return signingInput + "." + hmacSha256(signingInput);
        } catch (Exception e) {
            throw new IllegalStateException("No se pudo firmar JWT", e);
        }
    }

    private String hmacSha256(String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(signingKey, "HmacSHA256"));
            byte[] raw = mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
        } catch (Exception e) {
            throw new IllegalStateException("Error HMAC-SHA256", e);
        }
    }

    private byte[] sha256(byte[] input) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(input);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private String str(Object o) {
        return o == null ? "" : o.toString().trim();
    }
}
