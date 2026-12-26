package com.hoteltampur.backoffice.repository;

import com.hoteltampur.backoffice.model.UsuarioAdminEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface UsuarioAdminRepository extends JpaRepository<UsuarioAdminEntity, String> {
    Optional<UsuarioAdminEntity> findByUsuarioIgnoreCase(String usuario);
    Optional<UsuarioAdminEntity> findByCorreoIgnoreCase(String correo);
    boolean existsByUsuarioIgnoreCase(String usuario);
    boolean existsByCorreoIgnoreCase(String correo);
}
