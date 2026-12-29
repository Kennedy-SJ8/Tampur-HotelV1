package com.hoteltampur.pagos.repository;

import com.hoteltampur.pagos.model.PagoEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface PagoRepository extends JpaRepository<PagoEntity, String> {
    Optional<PagoEntity> findTopByCodigoReservaIgnoreCaseOrderByCreadoEnDesc(String codigoReserva);
    void deleteByCodigoReservaIgnoreCase(String codigoReserva);
    List<PagoEntity> findByEstadoIgnoreCaseOrderByCreadoEnDesc(String estado);
    List<PagoEntity> findTop100ByOrderByCreadoEnDesc();
}
