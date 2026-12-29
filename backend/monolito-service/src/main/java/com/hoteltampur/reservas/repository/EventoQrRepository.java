package com.hoteltampur.reservas.repository;

import com.hoteltampur.reservas.model.EventoQrEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;

@Repository
public interface EventoQrRepository extends JpaRepository<EventoQrEntity, String> {
    List<EventoQrEntity> findTop200ByOrderByCreadoEnDesc();
    List<EventoQrEntity> findByCodigoReservaOrderByCreadoEnAsc(String codigoReserva);
    void deleteByCodigoReservaIgnoreCase(String codigoReserva);
    long countByTipoEvento(String tipoEvento);
    long countByTipoEventoAndCreadoEnBetween(String tipoEvento, LocalDateTime inicio, LocalDateTime fin);
}
