package com.hoteltampur.backoffice.service;

import com.hoteltampur.backoffice.model.AuditLogEntity;
import com.hoteltampur.backoffice.repository.AuditLogRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;

import java.util.*;

/**
 * SRP: Bitácora limpia de operaciones aceptadas (conserva únicamente la última acción aceptada por recurso).
 */
@Service
public class AuditLogService {

    private static final Logger log = LoggerFactory.getLogger(AuditLogService.class);
    private static final Set<String> ACCIONES_RECHAZADAS = Set.of("LOGIN_FAIL", "LOGIN_BLOQUEADO");

    private final AuditLogRepository auditRepo;

    public AuditLogService(AuditLogRepository auditRepo) {
        this.auditRepo = auditRepo;
    }

    public void registrar(String usuario, String rol, String accion, String recurso, String detalle, String ip) {
        try {
            if (accion == null || ACCIONES_RECHAZADAS.contains(accion.trim().toUpperCase())) {
                return; // La bitácora registra únicamente operaciones aceptadas
            }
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

    /**
     * Devuelve únicamente la última operación aceptada por cada recurso (sin duplicados ni rechazos).
     */
    public List<AuditLogEntity> listarRecientes() {
        List<AuditLogEntity> todos = auditRepo.findTop200ByOrderByCreadoEnDesc();
        Map<String, AuditLogEntity> ultimaPorRecurso = new LinkedHashMap<>();
        for (AuditLogEntity item : todos) {
            if (item.getAccion() != null && ACCIONES_RECHAZADAS.contains(item.getAccion().toUpperCase())) {
                continue;
            }
            String clave = (item.getRecurso() != null && !item.getRecurso().isBlank())
                    ? item.getRecurso().trim().toUpperCase()
                    : item.getId();
            ultimaPorRecurso.putIfAbsent(clave, item); // Ya viene ordenado DESC -> conserva solo la última
        }
        return new ArrayList<>(ultimaPorRecurso.values());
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
