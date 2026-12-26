package com.hoteltampur.backoffice.controller;

import com.hoteltampur.backoffice.model.AuditLogEntity;
import com.hoteltampur.backoffice.service.AdminAnalyticsService;
import com.hoteltampur.backoffice.service.AdminAuthService;
import com.hoteltampur.backoffice.service.AdminAuthService.AuthResult;
import com.hoteltampur.backoffice.service.AdminUsuarioService;
import com.hoteltampur.backoffice.service.AdminUsuarioService.UsuarioDTO;
import com.hoteltampur.backoffice.service.AuditLogService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.Optional;

@RestController
@RequestMapping("/api/admin")
@CrossOrigin(origins = "*")
public class AdminController {

    public record LoginRequest(String usuario, String clave) {}
    public record RefreshRequest(String refreshToken) {}
    public record CrearUsuarioRequest(String usuario, String nombre, String clave, String rol) {}
    public record CambiarClaveRequest(String claveActual, String claveNueva) {}

    private final AdminAuthService auth;
    private final AdminUsuarioService usuarioService;
    private final AdminAnalyticsService analyticsService;
    private final AuditLogService auditLogService;

    public AdminController(AdminAuthService auth,
                           AdminUsuarioService usuarioService,
                           AdminAnalyticsService analyticsService,
                           AuditLogService auditLogService) {
        this.auth = auth;
        this.usuarioService = usuarioService;
        this.analyticsService = analyticsService;
        this.auditLogService = auditLogService;
    }

    @PostMapping("/login")
    public ResponseEntity<?> login(@RequestBody LoginRequest body, HttpServletRequest request) {
        if (body == null || body.usuario() == null || body.clave() == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Usuario y contraseña son obligatorios."));
        }
        String ip = obtenerIp(request);
        if (auth.isRateLimited(ip)) {
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                    .body(Map.of("error", "Demasiados intentos fallidos. Espere 15 minutos e intente nuevamente."));
        }
        Optional<AuthResult> res = auth.login(body.usuario(), body.clave(), ip);
        if (res.isEmpty()) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("error", "Usuario o contraseña incorrectos."));
        }
        return ResponseEntity.ok(res.get());
    }

    @PostMapping("/refresh")
    public ResponseEntity<?> refresh(@RequestBody RefreshRequest body, HttpServletRequest request) {
        if (body == null || body.refreshToken() == null || body.refreshToken().isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Refresh token obligatorio."));
        }
        return auth.refresh(body.refreshToken().trim(), obtenerIp(request))
                .<ResponseEntity<?>>map(ResponseEntity::ok)
                .orElse(ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                        .body(Map.of("error", "Refresh token expirado o inválido.")));
    }

    @PostMapping("/logout")
    public ResponseEntity<?> logout(@RequestBody(required = false) Map<String, String> body,
                                    HttpServletRequest request) {
        String access = body != null ? body.get("token") : null;
        String refresh = body != null ? body.get("refreshToken") : null;
        if (access == null || access.isBlank()) {
            String header = request.getHeader("Authorization");
            if (header != null && header.startsWith("Bearer ")) {
                access = header.substring(7).trim();
            }
        }
        auth.logout(access, refresh, obtenerIp(request));
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @GetMapping("/me")
    public ResponseEntity<?> sesionActual(Authentication authentication) {
        String usuario = authentication != null ? authentication.getName() : "admin";
        String rol = authentication != null && authentication.getAuthorities() != null
                ? authentication.getAuthorities().stream()
                    .map(a -> a.getAuthority().replace("ROLE_", ""))
                    .findFirst().orElse("RECEPCION")
                : "RECEPCION";
        return ResponseEntity.ok(Map.of("autenticado", true, "usuario", usuario, "rol", rol));
    }

    @GetMapping("/dashboard")
    @PreAuthorize("hasAnyRole('SUPERADMIN', 'RECEPCION')")
    public Map<String, Object> dashboardEjecutivo() {
        return analyticsService.construirDashboardEjecutivo();
    }

    @GetMapping(value = "/export/reservas.csv", produces = "text/csv; charset=UTF-8")
    @PreAuthorize("hasAnyRole('SUPERADMIN', 'RECEPCION')")
    public ResponseEntity<String> exportarCsv(HttpServletRequest request) {
        auditLogService.registrarActual("EXPORTAR_CSV", "admin/export/reservas.csv", "Descarga de reservas CSV", obtenerIp(request));
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"HotelTampur-Reservas.csv\"")
                .contentType(MediaType.parseMediaType("text/csv; charset=UTF-8"))
                .body(analyticsService.exportarReservasCsv());
    }

    @GetMapping("/usuarios")
    @PreAuthorize("hasRole('SUPERADMIN')")
    public List<UsuarioDTO> listarUsuarios() {
        return usuarioService.listar();
    }

    @PostMapping("/usuarios")
    @PreAuthorize("hasRole('SUPERADMIN')")
    public ResponseEntity<UsuarioDTO> crearUsuario(@RequestBody CrearUsuarioRequest body, HttpServletRequest request) {
        UsuarioDTO creado = usuarioService.crear(body.usuario(), body.nombre(), body.clave(), body.rol(), obtenerIp(request));
        return ResponseEntity.status(HttpStatus.CREATED).body(creado);
    }

    @PatchMapping("/usuarios/{id}/estado")
    @PreAuthorize("hasRole('SUPERADMIN')")
    public ResponseEntity<UsuarioDTO> cambiarEstadoUsuario(@PathVariable String id,
                                                           @RequestBody Map<String, Object> body,
                                                           Authentication authCtx,
                                                           HttpServletRequest request) {
        boolean activo = Boolean.TRUE.equals(body.get("activo"));
        return ResponseEntity.ok(usuarioService.cambiarEstado(id, activo, authCtx.getName(), obtenerIp(request)));
    }

    @PatchMapping("/usuarios/mi-clave")
    public ResponseEntity<?> cambiarMiClave(@RequestBody CambiarClaveRequest body,
                                            Authentication authCtx,
                                            HttpServletRequest request) {
        usuarioService.cambiarMiClave(authCtx.getName(), body.claveActual(), body.claveNueva(), obtenerIp(request));
        return ResponseEntity.ok(Map.of("ok", true, "mensaje", "Contraseña actualizada correctamente."));
    }

    @GetMapping("/auditoria")
    @PreAuthorize("hasRole('SUPERADMIN')")
    public List<AuditLogEntity> listarAuditoria() {
        return auditLogService.listarRecientes();
    }

    private String obtenerIp(HttpServletRequest request) {
        String fwd = request.getHeader("X-Forwarded-For");
        if (fwd != null && !fwd.isBlank()) return fwd.split(",")[0].trim();
        return request.getRemoteAddr();
    }
}
