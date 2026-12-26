package com.hoteltampur.backoffice.service;

import com.hoteltampur.backoffice.model.UsuarioAdminEntity;
import com.hoteltampur.backoffice.repository.UsuarioAdminRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * SRP + DIP: Autenticación multi-usuario con BCrypt, JWT (Access + Refresh),
 * rate limiting anti fuerza bruta y auditoría automática.
 */
@Service
public class AdminAuthService {

    private static final long LOGIN_WINDOW_MS = 15L * 60 * 1000;
    private static final int MAX_LOGIN_ATTEMPTS = 12;

    private static class LoginAttempt {
        int count;
        long resetAt;
        LoginAttempt(int count, long resetAt) {
            this.count = count;
            this.resetAt = resetAt;
        }
    }

    public record AuthResult(String token, String refreshToken, String usuario, String nombre, String rol) {}

    private final UsuarioAdminRepository usuarioRepo;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenService jwtTokenService;
    private final AuditLogService auditLogService;
    private final Clock clock;
    private final String fallbackUser;
    private final String fallbackClave;

    private final ConcurrentHashMap<String, LoginAttempt> loginAttempts = new ConcurrentHashMap<>();

    public AdminAuthService(UsuarioAdminRepository usuarioRepo,
                            PasswordEncoder passwordEncoder,
                            JwtTokenService jwtTokenService,
                            AuditLogService auditLogService,
                            Clock clock,
                            @Value("${admin.usuario:admin}") String fallbackUser,
                            @Value("${admin.clave:}") String fallbackClave) {
        this.usuarioRepo = usuarioRepo;
        this.passwordEncoder = passwordEncoder;
        this.jwtTokenService = jwtTokenService;
        this.auditLogService = auditLogService;
        this.clock = clock;
        this.fallbackUser = fallbackUser != null ? fallbackUser.trim() : "admin";
        this.fallbackClave = fallbackClave != null ? fallbackClave : "";
    }

    public boolean isRateLimited(String ip) {
        String key = (ip == null || ip.isBlank()) ? "unknown" : ip;
        long now = clock.millis();
        LoginAttempt attempt = loginAttempts.get(key);
        return attempt != null && now <= attempt.resetAt && attempt.count >= MAX_LOGIN_ATTEMPTS;
    }

    public Optional<AuthResult> login(String usuarioInput, String claveInput, String ip) {
        String key = (ip == null || ip.isBlank()) ? "unknown" : ip;
        if (isRateLimited(key)) return Optional.empty();
        if (usuarioInput == null || claveInput == null || usuarioInput.isBlank() || claveInput.isBlank()) {
            registrarIntentoFallido(key, usuarioInput);
            return Optional.empty();
        }

        String usr = usuarioInput.trim();
        Optional<UsuarioAdminEntity> userOpt = usuarioRepo.findByUsuarioIgnoreCase(usr);

        if (userOpt.isPresent()) {
            UsuarioAdminEntity u = userOpt.get();
            if (!u.isActivo()) {
                auditLogService.registrar(usr, u.getRol(), "LOGIN_BLOQUEADO", "admin/login", "Cuenta desactivada", ip);
                return Optional.empty();
            }
            if (passwordEncoder.matches(claveInput, u.getPasswordHash())) {
                loginAttempts.remove(key);
                u.setUltimoAcceso(LocalDateTime.now(clock));
                usuarioRepo.save(u);
                String access = jwtTokenService.generarAccessToken(u.getUsuario(), u.getRol(), u.getNombre());
                String refresh = jwtTokenService.generarRefreshToken(u.getUsuario(), u.getRol(), u.getNombre());
                auditLogService.registrar(u.getUsuario(), u.getRol(), "LOGIN_OK", "admin/login", "Inicio de sesión JWT exitoso", ip);
                return Optional.of(new AuthResult(access, refresh, u.getUsuario(), u.getNombre(), u.getRol()));
            }
            registrarIntentoFallido(key, usr);
            return Optional.empty();
        }

        // Respaldo de emergencia si la tabla aún no fue sembrada y coincide con env vars
        if (!fallbackClave.isBlank() && fallbackUser.equalsIgnoreCase(usr) && fallbackClave.equals(claveInput)) {
            loginAttempts.remove(key);
            String access = jwtTokenService.generarAccessToken(fallbackUser, "SUPERADMIN", "Administrador Principal");
            String refresh = jwtTokenService.generarRefreshToken(fallbackUser, "SUPERADMIN", "Administrador Principal");
            auditLogService.registrar(fallbackUser, "SUPERADMIN", "LOGIN_OK", "admin/login", "Acceso por credencial de entorno", ip);
            return Optional.of(new AuthResult(access, refresh, fallbackUser, "Administrador Principal", "SUPERADMIN"));
        }

        registrarIntentoFallido(key, usr);
        return Optional.empty();
    }

    public Optional<AuthResult> refresh(String refreshToken, String ip) {
        return jwtTokenService.validar(refreshToken, "refresh").flatMap(claims -> {
            Optional<UsuarioAdminEntity> uOpt = usuarioRepo.findByUsuarioIgnoreCase(claims.usuario());
            if (uOpt.isPresent() && !uOpt.get().isActivo()) {
                return Optional.empty();
            }
            jwtTokenService.revocar(refreshToken);
            String rol = uOpt.map(UsuarioAdminEntity::getRol).orElse(claims.rol());
            String nombre = uOpt.map(UsuarioAdminEntity::getNombre).orElse(claims.nombre());
            String newAccess = jwtTokenService.generarAccessToken(claims.usuario(), rol, nombre);
            String newRefresh = jwtTokenService.generarRefreshToken(claims.usuario(), rol, nombre);
            return Optional.of(new AuthResult(newAccess, newRefresh, claims.usuario(), nombre, rol));
        });
    }

    public void logout(String accessToken, String refreshToken, String ip) {
        jwtTokenService.validar(accessToken, null).ifPresent(c ->
                auditLogService.registrar(c.usuario(), c.rol(), "LOGOUT", "admin/logout", "Cierre de sesión", ip));
        jwtTokenService.revocar(accessToken);
        jwtTokenService.revocar(refreshToken);
    }

    private void registrarIntentoFallido(String ip, String usuario) {
        long now = clock.millis();
        loginAttempts.compute(ip, (k, existing) -> {
            if (existing == null || now > existing.resetAt) {
                return new LoginAttempt(1, now + LOGIN_WINDOW_MS);
            }
            existing.count++;
            return existing;
        });
        auditLogService.registrar(usuario == null ? "desconocido" : usuario, "ANON", "LOGIN_FAIL", "admin/login", "Credenciales incorrectas", ip);
    }
}
