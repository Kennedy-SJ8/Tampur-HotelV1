package com.hoteltampur.backoffice.service;

import com.hoteltampur.backoffice.model.UsuarioAdminEntity;
import com.hoteltampur.backoffice.repository.UsuarioAdminRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.*;
import java.util.regex.Pattern;

/**
 * SRP: Administración de operadores RBAC del Backoffice con contraseñas BCrypt
 * y recuperación de contraseña mediante código de 6 dígitos enviado por correo.
 */
@Service
public class AdminUsuarioService {

    private static final Set<String> ROLES_VALIDOS = Set.of("SUPERADMIN", "RECEPCION", "CAJA", "HOUSEKEEPING");
    private static final Pattern PATRON_CORREO = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final long RESET_EXPIRA_MINUTOS = 15L;

    public record UsuarioDTO(String id, String usuario, String nombre, String correo, String rol,
                             boolean activo, LocalDateTime ultimoAcceso, LocalDateTime creadoEn) {}

    private final UsuarioAdminRepository repo;
    private final PasswordEncoder passwordEncoder;
    private final AuditLogService auditLogService;
    private final AdminCorreoService correoService;
    private final Clock clock;
    private final String defaultAdminEmail;

    public AdminUsuarioService(UsuarioAdminRepository repo,
                               PasswordEncoder passwordEncoder,
                               AuditLogService auditLogService,
                               AdminCorreoService correoService,
                               Clock clock,
                               @Value("${hotel.notify-email:kennedyjacay17@gmail.com}") String defaultAdminEmail) {
        this.repo = repo;
        this.passwordEncoder = passwordEncoder;
        this.auditLogService = auditLogService;
        this.correoService = correoService;
        this.clock = clock;
        this.defaultAdminEmail = defaultAdminEmail != null ? defaultAdminEmail.trim().toLowerCase() : "";
    }

    public List<UsuarioDTO> listar() {
        return repo.findAll().stream()
                .sorted(Comparator.comparing(UsuarioAdminEntity::getCreadoEn, Comparator.nullsLast(Comparator.naturalOrder())))
                .map(this::toDto)
                .toList();
    }

    @Transactional
    public UsuarioDTO crear(String usuario, String nombre, String correo, String clave, String rol, String ip) {
        if (usuario == null || !usuario.trim().matches("^[a-zA-Z0-9._-]{3,40}$")) {
            throw new IllegalArgumentException("El usuario debe tener entre 3 y 40 caracteres alfanuméricos.");
        }
        if (nombre == null || nombre.trim().length() < 3) {
            throw new IllegalArgumentException("El nombre completo es obligatorio (mínimo 3 caracteres).");
        }
        String correoNorm = validarCorreoObligatorio(correo);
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
        if (repo.existsByCorreoIgnoreCase(correoNorm)) {
            throw new IllegalArgumentException("El correo '" + correoNorm + "' ya está asignado a otro operador.");
        }

        String id = "USR-" + UUID.randomUUID().toString().replace("-", "").substring(0, 10).toUpperCase();
        UsuarioAdminEntity entity = new UsuarioAdminEntity(
                id, usr, nombre.trim(), correoNorm, passwordEncoder.encode(clave), rolNorm
        );
        repo.save(entity);
        auditLogService.registrarActual("CREAR_USUARIO", "usuarios_admin/" + usr,
                "Rol: " + rolNorm + " · Correo: " + correoNorm, ip);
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
    public UsuarioDTO actualizarCorreoPorId(String id, String correo, String ip) {
        String correoNorm = validarCorreoObligatorio(correo);
        UsuarioAdminEntity entity = repo.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Usuario no encontrado."));
        repo.findByCorreoIgnoreCase(correoNorm).ifPresent(otro -> {
            if (!otro.getId().equals(entity.getId())) {
                throw new IllegalArgumentException("Ese correo ya pertenece a otro operador.");
            }
        });
        entity.setCorreo(correoNorm);
        repo.save(entity);
        auditLogService.registrarActual("ACTUALIZAR_CORREO", "usuarios_admin/" + entity.getUsuario(),
                "Correo recuperación: " + correoNorm, ip);
        return toDto(entity);
    }

    @Transactional
    public UsuarioDTO actualizarMiCorreo(String usuarioActual, String correo, String ip) {
        UsuarioAdminEntity entity = repo.findByUsuarioIgnoreCase(usuarioActual)
                .orElseThrow(() -> new IllegalArgumentException("Cuenta no encontrada en base de datos."));
        return actualizarCorreoPorId(entity.getId(), correo, ip);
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

    @Transactional
    public Map<String, Object> solicitarRecuperacionClave(String identificador, String ip) {
        if (identificador == null || identificador.isBlank()) {
            throw new IllegalArgumentException("Ingrese su usuario o correo electrónico registrado.");
        }
        String q = identificador.trim();
        Optional<UsuarioAdminEntity> opt = repo.findByUsuarioIgnoreCase(q)
                .or(() -> repo.findByCorreoIgnoreCase(q));

        if (opt.isEmpty()) {
            throw new IllegalArgumentException("No encontramos una cuenta activa con ese usuario o correo.");
        }

        UsuarioAdminEntity user = opt.get();
        if (!user.isActivo()) {
            throw new IllegalArgumentException("Esta cuenta se encuentra desactivada. Contacte al administrador.");
        }

        String destino = user.getCorreo();
        if ((destino == null || destino.isBlank()) && "SUPERADMIN".equalsIgnoreCase(user.getRol()) && !defaultAdminEmail.isBlank()) {
            destino = defaultAdminEmail;
            user.setCorreo(destino);
        }
        if (destino == null || destino.isBlank()) {
            throw new IllegalArgumentException("Esta cuenta aún no tiene un correo registrado. Pida al SUPERADMIN que registre su correo en Seguridad & Usuarios.");
        }

        String codigo6 = String.format("%06d", RANDOM.nextInt(1_000_000));
        user.setResetCodeHash(passwordEncoder.encode(codigo6));
        user.setResetExpiraEn(LocalDateTime.now(clock).plusMinutes(RESET_EXPIRA_MINUTOS));
        repo.save(user);

        correoService.enviarCodigoRecuperacion(destino, user.getNombre(), user.getUsuario(), codigo6);
        auditLogService.registrar(user.getUsuario(), user.getRol(), "SOLICITAR_RESET_CLAVE",
                "usuarios_admin/" + user.getUsuario(), "Código enviado a " + enmascararCorreo(destino), ip);

        return Map.of(
                "ok", true,
                "correoEnmascarado", enmascararCorreo(destino),
                "mensaje", "Enviamos un código de 6 dígitos a " + enmascararCorreo(destino) + " (válido por 15 minutos)."
        );
    }

    @Transactional
    public void confirmarRecuperacionClave(String identificador, String codigo, String nuevaClave, String ip) {
        if (identificador == null || identificador.isBlank()) {
            throw new IllegalArgumentException("Indique su usuario o correo registrado.");
        }
        if (codigo == null || !codigo.trim().matches("^\\d{6}$")) {
            throw new IllegalArgumentException("Ingrese el código de verificación de 6 dígitos enviado a su correo.");
        }
        if (nuevaClave == null || nuevaClave.length() < 8) {
            throw new IllegalArgumentException("La nueva contraseña debe tener al menos 8 caracteres.");
        }

        String q = identificador.trim();
        UsuarioAdminEntity user = repo.findByUsuarioIgnoreCase(q)
                .or(() -> repo.findByCorreoIgnoreCase(q))
                .orElseThrow(() -> new IllegalArgumentException("Cuenta no encontrada."));

        if (!user.isActivo()) {
            throw new IllegalArgumentException("Esta cuenta está desactivada.");
        }
        if (user.getResetCodeHash() == null || user.getResetExpiraEn() == null) {
            throw new IllegalArgumentException("No hay una solicitud de recuperación activa. Solicite un nuevo código.");
        }
        if (LocalDateTime.now(clock).isAfter(user.getResetExpiraEn())) {
            user.setResetCodeHash(null);
            user.setResetExpiraEn(null);
            repo.save(user);
            throw new IllegalArgumentException("El código ha expirado (15 min). Solicite uno nuevo.");
        }
        if (!passwordEncoder.matches(codigo.trim(), user.getResetCodeHash())) {
            throw new IllegalArgumentException("El código de verificación es incorrecto.");
        }

        user.setPasswordHash(passwordEncoder.encode(nuevaClave));
        user.setResetCodeHash(null);
        user.setResetExpiraEn(null);
        repo.save(user);
        auditLogService.registrar(user.getUsuario(), user.getRol(), "RESET_CLAVE_OK",
                "usuarios_admin/" + user.getUsuario(), "Contraseña restablecida por correo", ip);
    }

    private String validarCorreoObligatorio(String correo) {
        if (correo == null || correo.isBlank()) {
            throw new IllegalArgumentException("El correo electrónico es obligatorio para recuperar la contraseña.");
        }
        String c = correo.trim().toLowerCase();
        if (!PATRON_CORREO.matcher(c).matches()) {
            throw new IllegalArgumentException("Ingrese un correo electrónico válido (ej. recepcion@hotel.com).");
        }
        return c;
    }

    private String enmascararCorreo(String correo) {
        int at = correo.indexOf('@');
        if (at <= 1) return "***" + correo.substring(Math.max(0, at));
        return correo.charAt(0) + "***" + correo.substring(at - 1);
    }

    private UsuarioDTO toDto(UsuarioAdminEntity e) {
        return new UsuarioDTO(e.getId(), e.getUsuario(), e.getNombre(),
                e.getCorreo() != null ? e.getCorreo() : "", e.getRol(),
                e.isActivo(), e.getUltimoAcceso(), e.getCreadoEn());
    }
}
