package com.hoteltampur.reservas.service;

import com.hoteltampur.reservas.model.DisponibilidadEntity;
import com.hoteltampur.reservas.model.HabitacionEntity;
import com.hoteltampur.reservas.repository.DisponibilidadRepository;
import com.hoteltampur.reservas.repository.HabitacionRepository;
import com.hoteltampur.reservas.repository.ReservaRepository;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * SRP: Encapsula exclusivamente el cálculo de disponibilidad, asignación
 * de habitación (preferida o automática) y bloqueo de fechas en el calendario.
 */
@Service
public class DisponibilidadService {

    private final HabitacionRepository habitacionRepo;
    private final ReservaRepository reservaRepo;
    private final DisponibilidadRepository disponibilidadRepo;

    public DisponibilidadService(HabitacionRepository habitacionRepo,
                                 ReservaRepository reservaRepo,
                                 DisponibilidadRepository disponibilidadRepo) {
        this.habitacionRepo = habitacionRepo;
        this.reservaRepo = reservaRepo;
        this.disponibilidadRepo = disponibilidadRepo;
    }

    public boolean estaDisponible(String idHabitacion, LocalDate entrada, LocalDate salida) {
        if (idHabitacion == null || idHabitacion.isBlank() || entrada == null || salida == null || !salida.isAfter(entrada)) {
            return false;
        }
        long solapamientos = reservaRepo.countSolapamientosPorHabitacion(idHabitacion, entrada, salida);
        if (solapamientos > 0) return false;
        LocalDate ultimaNoche = salida.minusDays(1);
        List<DisponibilidadEntity> bloqueos = disponibilidadRepo
                .findByNumeroHabitacionAndFechaBetween(idHabitacion, entrada, ultimaNoche);
        return bloqueos.isEmpty();
    }

    public List<HabitacionEntity> listarDisponiblesEnFechas(LocalDate entrada, LocalDate salida) {
        if (entrada == null || salida == null || !salida.isAfter(entrada)) {
            return List.of();
        }
        return habitacionRepo.findAll().stream()
                .filter(h -> !"Mantenimiento".equalsIgnoreCase(h.getEstado()))
                .filter(h -> estaDisponible(h.getId(), entrada, salida))
                .sorted(Comparator.comparingInt(HabitacionEntity::getPisoSeguro)
                        .thenComparingInt(HabitacionEntity::getNumeroSeguro))
                .toList();
    }

    public String asignarHabitacionLibre(String tipo, LocalDate entrada, LocalDate salida, String preferida) {
        List<HabitacionEntity> candidatas = habitacionRepo.findByTipo(tipo).stream()
                .filter(h -> !"Mantenimiento".equalsIgnoreCase(h.getEstado()))
                .sorted(Comparator.comparingInt(HabitacionEntity::getPisoSeguro)
                        .thenComparingInt(HabitacionEntity::getNumeroSeguro))
                .toList();

        if (preferida != null && !preferida.isBlank()) {
            String pref = preferida.trim().toUpperCase();
            for (HabitacionEntity h : candidatas) {
                if (h.getId().equalsIgnoreCase(pref) && estaDisponible(h.getId(), entrada, salida)) {
                    return h.getId();
                }
            }
        }

        for (HabitacionEntity h : candidatas) {
            if (estaDisponible(h.getId(), entrada, salida)) {
                return h.getId();
            }
        }
        return null;
    }

    public void bloquearFechas(LocalDate entrada, LocalDate salida, String idHabitacion, String codigoReserva) {
        if (entrada == null || salida == null || idHabitacion == null || idHabitacion.isBlank()) return;
        List<DisponibilidadEntity> bloques = new ArrayList<>();
        LocalDate fecha = entrada;
        while (fecha.isBefore(salida)) {
            String id = idHabitacion + "_" + fecha;
            DisponibilidadEntity existente = disponibilidadRepo.findById(id).orElse(null);
            if (existente != null) {
                if (codigoReserva == null || !codigoReserva.equalsIgnoreCase(existente.getCodigoReserva())) {
                    throw new IllegalStateException("La habitación " + idHabitacion
                            + " acaba de ser ocupada el " + fecha + " por otra reserva.");
                }
            } else {
                bloques.add(new DisponibilidadEntity(id, idHabitacion, fecha, "reservada", codigoReserva));
            }
            fecha = fecha.plusDays(1);
        }
        if (!bloques.isEmpty()) {
            disponibilidadRepo.saveAll(bloques);
        }
    }

    public void liberarFechasDeReserva(String codigoReserva) {
        disponibilidadRepo.deleteByCodigoReserva(codigoReserva);
    }
}
