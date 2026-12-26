package com.hoteltampur.backoffice.service;

import com.hoteltampur.backoffice.model.UsuarioAdminEntity;
import com.hoteltampur.backoffice.repository.UsuarioAdminRepository;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.*;

/**
 * SRP: Administración de operadores RBAC del Backoffice con contraseñas BCrypt.
 */
@Service
public class AdminUsuarioService {

    private static final Set<String> ROLES_VALIDOS = Set.of("SUPERADMIN", "RECEPCION", "CAJA", "HOUSEKEEPING");

    public record UsuarioDTO(String id, String usuario, String nombre, String rol,
                             boolean activo, LocalDateTime ultimoAcceso, LocalDateTime creadoEn) {}

    private final UsuarioAdminRepository repo;
    private final PasswordEncoder passwordEncoder;
    private final AuditLogService auditLogService;

    public AdminUsuarioService(UsuarioAdminRepository repo,
                               PasswordEncoder passwordEncoder,
                               AuditLogService auditLogService) {
        this.repo = repo;
        this.passwordEncoder = passwordEncoder;
        this.auditLogService = auditLogService;
    }

    public List<UsuarioDTO> listar() {
        return repo.findAll().stream()
                .sorted(Comparator.comparing(UsuarioAdminEntity::getCreadoEn, Comparator.nullsLast(Comparator.naturalOrder())))
                .map(this::toDto)
                .toList();
    }

    @Transactional
    public UsuarioDTO crear(String usuario, String nombre, String clave, String rol, String ip) {
        if (usuario == null || !usuario.trim().matches("^[a-zA-Z0-9._-]{3,40}$")) {
            throw new IllegalArgumentException("El usuario debe tener entre 3 y 40 caracteres alfanuméricos.");
        }
        if (nombre == null || nombre.trim().length() < 3) {
            throw new IllegalArgumentException("El nombre completo es obligatorio (mínimo 3 caracteres).");
        }
        if (clave == null || clave.length() < 8) {
            throw new IllegalArgumentException("La contraseña debe tener al menos 8 caracteres.");
        }
        String rolNorm = (rol == null ? "RECEPCION" : rol.trim().toUpperCase());
        if (!ROLES_VALIDOS.contains(rolNorm)) {
            throw new IllegalArgumentException("Rol inválido. Use SUPERADMIN, RECEPCION, CAJA o HOUSEKEEPING.");
        }
        String usr = usuario.trim().toLowerCase();
        if (repo.existsByUsuarioIgnoreCase(usr)) {
            throw new IllegalArgumentException("El usuario '" + usr + "' ya existe.");
        }

        String id = "USR-" + UUID.randomUUID().toString().replace("-", "").substring(0, 10).toUpperCase();
        UsuarioAdminEntity entity = new UsuarioAdminEntity(
                id, usr, nombre.trim(), passwordEncoder.encode(clave), rolNorm
        );
        repo.save(entity);
        auditLogService.registrarActual("CREAR_USUARIO", "usuarios_admin/" + usr, "Rol asignado: " + rolNorm, ip);
        return toDto(entity);
    }

    @Transactional
    public UsuarioDTO cambiarEstado(String id, boolean activo, String usuarioSolicitante, String ip) {
        UsuarioAdminEntity entity = repo.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Usuario no encontrado."));
        if (!activo && entity.getUsuario().equalsIgnoreCase(usuarioSolicitante)) {
            throw new IllegalArgumentException("No puede desactivar su propia cuenta mientras está en sesión.");
        }
        entity.setActivo(activo);
        repo.save(entity);
        auditLogService.registrarActual("ESTADO_USUARIO", "usuarios_admin/" + entity.getUsuario(),
                activo ? "Cuenta activada" : "Cuenta desactivada", ip);
        return toDto(entity);
    }

    @Transactional
    public void cambiarMiClave(String usuarioActual, String claveActual, String claveNueva, String ip) {
        if (claveNueva == null || claveNueva.length() < 8) {
            throw new IllegalArgumentException("La nueva contraseña debe tener al menos 8 caracteres.");
        }
        UsuarioAdminEntity entity = repo.findByUsuarioIgnoreCase(usuarioActual)
                .orElseThrow(() -> new IllegalArgumentException("Cuenta no encontrada en base de datos."));
        if (claveActual == null || !passwordEncoder.matches(claveActual, entity.getPasswordHash())) {
            throw new IllegalArgumentException("La contraseña actual es incorrecta.");
        }
        entity.setPasswordHash(passwordEncoder.encode(claveNueva));
        repo.save(entity);
        auditLogService.registrarActual("CAMBIO_CLAVE", "usuarios_admin/" + usuarioActual, "Contraseña actualizada", ip);
    }

    private UsuarioDTO toDto(UsuarioAdminEntity e) {
        return new UsuarioDTO(e.getId(), e.getUsuario(), e.getNombre(), e.getRol(),
                e.isActivo(), e.getUltimoAcceso(), e.getCreadoEn());
    }
}
