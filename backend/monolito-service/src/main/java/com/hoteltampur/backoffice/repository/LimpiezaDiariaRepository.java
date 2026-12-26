package com.hoteltampur.backoffice.repository;

import com.hoteltampur.backoffice.model.LimpiezaDiariaEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

@Repository
public interface LimpiezaDiariaRepository extends JpaRepository<LimpiezaDiariaEntity, String> {
    List<LimpiezaDiariaEntity> findByFecha(LocalDate fecha);
    Optional<LimpiezaDiariaEntity> findByFechaAndNumero(LocalDate fecha, int numero);
}
