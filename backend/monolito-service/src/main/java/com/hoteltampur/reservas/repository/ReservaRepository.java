package com.hoteltampur.reservas.repository;

import com.hoteltampur.reservas.model.ReservaEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

@Repository
public interface ReservaRepository extends JpaRepository<ReservaEntity, String> {

    @Query("SELECT COUNT(r) FROM ReservaEntity r WHERE r.tipoHabitacion = :tipo " +
           "AND r.estado <> 'Cancelada' " +
           "AND (r.estadoEstadia IS NULL OR r.estadoEstadia <> 'CHECKED_OUT') " +
           "AND r.fechaSalida > :fechaEntrada AND r.fechaEntrada < :fechaSalida")
    long countOcupadasPorTipo(@Param("tipo") String tipo,
                              @Param("fechaEntrada") LocalDate fechaEntrada,
                              @Param("fechaSalida") LocalDate fechaSalida);

    @Query("SELECT COUNT(r) FROM ReservaEntity r WHERE r.numeroHabitacion = :numHab " +
           "AND r.estado <> 'Cancelada' " +
           "AND (r.estadoEstadia IS NULL OR r.estadoEstadia <> 'CHECKED_OUT') " +
           "AND r.fechaSalida > :fechaEntrada AND r.fechaEntrada < :fechaSalida")
    long countSolapamientosPorHabitacion(@Param("numHab") String numHab,
                                         @Param("fechaEntrada") LocalDate fechaEntrada,
                                         @Param("fechaSalida") LocalDate fechaSalida);

    @Query("SELECT r FROM ReservaEntity r WHERE r.estado <> 'Cancelada' " +
           "AND r.fechaEntrada <= :fin AND r.fechaSalida >= :inicio")
    List<ReservaEntity> findActivasEnRango(@Param("inicio") LocalDate inicio,
                                           @Param("fin") LocalDate fin);

    List<ReservaEntity> findByEstadoNot(String estado);

    Optional<ReservaEntity> findByIdempotencyKey(String idempotencyKey);

    Optional<ReservaEntity> findByQrToken(String qrToken);

    Optional<ReservaEntity> findByCodigoIgnoreCase(String codigo);

    List<ReservaEntity> findByEstadoEstadia(String estadoEstadia);

    List<ReservaEntity> findByQrTokenIsNull();

    @Query("SELECT r FROM ReservaEntity r WHERE UPPER(r.dni) = UPPER(:dni) " +
           "AND r.estado <> 'Cancelada' " +
           "AND (r.estadoEstadia IS NULL OR r.estadoEstadia <> 'CHECKED_OUT') " +
           "AND r.fechaSalida > :fechaEntrada AND r.fechaEntrada < :fechaSalida")
    List<ReservaEntity> buscarSolapamientoPorHuesped(@Param("dni") String dni,
                                                     @Param("fechaEntrada") LocalDate fechaEntrada,
                                                     @Param("fechaSalida") LocalDate fechaSalida);

    @Query("SELECT r FROM ReservaEntity r WHERE r.estado <> 'Cancelada' " +
           "AND UPPER(COALESCE(r.estadoEstadia, 'PENDIENTE')) = 'CHECKED_IN' " +
           "AND r.fechaSalida <= :hoy " +
           "AND r.alertaCheckoutEnviadaEn IS NULL")
    List<ReservaEntity> findPendientesAlertaCheckout(@Param("hoy") LocalDate hoy);

    @Query("SELECT r FROM ReservaEntity r WHERE r.dni = :dni " +
           "AND r.tipoHabitacion = :tipo " +
           "AND r.fechaEntrada = :fechaEntrada " +
           "AND r.fechaSalida = :fechaSalida " +
           "AND r.estado <> 'Cancelada'")
    List<ReservaEntity> buscarDuplicada(@Param("dni") String dni,
                                         @Param("tipo") String tipo,
                                         @Param("fechaEntrada") LocalDate fechaEntrada,
                                         @Param("fechaSalida") LocalDate fechaSalida);
}
