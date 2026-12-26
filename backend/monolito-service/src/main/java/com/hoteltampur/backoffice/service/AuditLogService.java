package com.hoteltampur.backoffice.service;

import com.hoteltampur.backoffice.model.AuditLogEntity;
import com.hoteltampur.backoffice.repository.AuditLogRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.UUID;

/**
 * SRP: Registra eventos de seguridad y acciones administrativas en Supabase (audit_logs).
 */
@Service
public class AuditLogService {

    private static final Logger log = LoggerFactory.getLogger(AuditLogService.class);
    private final AuditLogRepository auditRepo;

    public AuditLogService(AuditLogRepository auditRepo) {
        this.auditRepo = auditRepo;
    }

    public void registrar(String usuario, String rol, String accion, String recurso, String detalle, String ip) {
        try {
            String usr = (usuario == null || usuario.isBlank()) ? usuarioActual() : usuario.trim();
            String rl = (rol == null || rol.isBlank()) ? rolActual() : rol.trim();
            String id = "AUD-" + UUID.randomUUID().toString().replace("-", "").substring(0, 14).toUpperCase();
            String detSeguro = detalle != null && detalle.length() > 240 ? detalle.substring(0, 240) : detalle;
            auditRepo.save(new AuditLogEntity(id, usr, rl, accion, recurso, detSeguro, ip));
        } catch (Exception e) {
            log.warn("No se pudo guardar registro de auditoría {}: {}", accion, e.getMessage());
        }
    }

    public void registrarActual(String accion, String recurso, String detalle, String ip) {
        registrar(usuarioActual(), rolActual(), accion, recurso, detalle, ip);
    }

    public List<AuditLogEntity> listarRecientes() {
        return auditRepo.findTop200ByOrderByCreadoEnDesc();
    }

    public String usuarioActual() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.isAuthenticated() && auth.getName() != null) {
            return auth.getName();
        }
        return "sistema";
    }

    public String rolActual() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getAuthorities() != null) {
            return auth.getAuthorities().stream()
                    .map(a -> a.getAuthority().replace("ROLE_", ""))
                    .findFirst()
                    .orElse("ANON");
        }
        return "ANON";
    }
}
