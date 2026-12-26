package com.hoteltampur.backoffice.repository;

import com.hoteltampur.backoffice.model.AuditLogEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface AuditLogRepository extends JpaRepository<AuditLogEntity, String> {
    List<AuditLogEntity> findTop200ByOrderByCreadoEnDesc();
}
