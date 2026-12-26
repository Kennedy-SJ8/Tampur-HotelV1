package com.hoteltampur.backoffice.service;

import com.hoteltampur.backoffice.model.LimpiezaDiariaEntity;
import com.hoteltampur.backoffice.repository.LimpiezaDiariaRepository;
import com.hoteltampur.reservas.model.HabitacionEntity;
import com.hoteltampur.reservas.model.ReservaEntity;
import com.hoteltampur.reservas.repository.HabitacionRepository;
import com.hoteltampur.reservas.repository.ReservaRepository;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.LocalDate;
import java.util.*;
import java.util.stream.Collectors;

/**
 * SRP: Construye el plano arquitectónico enriquecido por pisos (1–4) con estado en tiempo real,
 * vista, área m², ala, limpieza y huésped alojado actualmente.
 */
@Service
public class OcupacionService {

    public record HabitacionPlanoDTO(
            String id,
            String tipo,
            int piso,
            int numero,
            String ala,
            String vista,
            int areaM2,
            int capacidad,
            double precioNoche,
            String descripcion,
            String estado,
            String limpieza,
            String huespedActual,
            String codigoReservaActual,
            String estadoEstadiaActual
    ) {}

    private final HabitacionRepository habitacionRepo;
    private final ReservaRepository reservaRepo;
    private final LimpiezaDiariaRepository limpiezaRepo;
    private final LimpiezaService limpiezaService;
    private final Clock clock;

    public OcupacionService(HabitacionRepository habitacionRepo,
                            ReservaRepository reservaRepo,
                            LimpiezaDiariaRepository limpiezaRepo,
                            LimpiezaService limpiezaService,
                            Clock clock) {
        this.habitacionRepo = habitacionRepo;
        this.reservaRepo = reservaRepo;
        this.limpiezaRepo = limpiezaRepo;
        this.limpiezaService = limpiezaService;
        this.clock = clock;
    }

    public List<HabitacionPlanoDTO> obtenerPlanoCompleto() {
        List<HabitacionEntity> lista = habitacionRepo.findAll();
        LocalDate hoy = LocalDate.now(clock);
        List<ReservaEntity> activasHoy = reservaRepo.findActivasEnRango(hoy, hoy);
        Map<Integer, LimpiezaDiariaEntity> estadoBd = limpiezaRepo.findByFecha(hoy).stream()
                .collect(Collectors.toMap(LimpiezaDiariaEntity::getNumero, e -> e, (a, b) -> a));

        Set<Integer> seleccionadas = limpiezaService.seleccionarHabitacionesLimpieza(lista, hoy, activasHoy);
        seleccionadas.addAll(estadoBd.keySet());

        return lista.stream()
                .map(h -> toPlanoDto(h, hoy, activasHoy, estadoBd, seleccionadas))
                .sorted(Comparator.comparingInt(HabitacionPlanoDTO::piso)
                        .thenComparingInt(HabitacionPlanoDTO::numero))
                .toList();
    }

    public HabitacionPlanoDTO cambiarEstado(String id, String nuevoEstado) {
        if (!List.of("Libre", "Ocupada", "Limpieza", "Mantenimiento").contains(nuevoEstado)) {
            throw new IllegalArgumentException("Estado de habitación no válido: " + nuevoEstado);
        }
        HabitacionEntity entity = habitacionRepo.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Habitación no encontrada: " + id));
        entity.setEstado(nuevoEstado);
        habitacionRepo.save(entity);

        LocalDate hoy = LocalDate.now(clock);
        List<ReservaEntity> activasHoy = reservaRepo.findActivasEnRango(hoy, hoy);
        Map<Integer, LimpiezaDiariaEntity> estadoBd = limpiezaRepo.findByFecha(hoy).stream()
                .collect(Collectors.toMap(LimpiezaDiariaEntity::getNumero, e -> e, (a, b) -> a));
        Set<Integer> sel = estadoBd.keySet();
        return toPlanoDto(entity, hoy, activasHoy, estadoBd, sel);
    }

    private HabitacionPlanoDTO toPlanoDto(HabitacionEntity h, LocalDate hoy,
                                          List<ReservaEntity> activasHoy,
                                          Map<Integer, LimpiezaDiariaEntity> estadoBd,
                                          Set<Integer> seleccionadas) {
        int num = h.getNumeroSeguro();
        LimpiezaDiariaEntity reg = estadoBd.get(num);

        Optional<ReservaEntity> reservaHoy = activasHoy.stream()
                .filter(r -> h.getId().equalsIgnoreCase(r.getNumeroHabitacion()))
                .filter(r -> !"CHECKED_OUT".equalsIgnoreCase(r.getEstadoEstadia()))
                .filter(r -> "Confirmada".equalsIgnoreCase(r.getEstado()) || "CHECKED_IN".equalsIgnoreCase(r.getEstadoEstadia()))
                .filter(r -> r.getFechaEntrada() != null && r.getFechaSalida() != null)
                .filter(r -> "CHECKED_IN".equalsIgnoreCase(r.getEstadoEstadia())
                        || (!hoy.isBefore(r.getFechaEntrada()) && hoy.isBefore(r.getFechaSalida())))
                .findFirst();

        String estadoEfectivo = h.getEstado();
        boolean ocupadaReal = "Ocupada".equalsIgnoreCase(estadoEfectivo)
                || reservaHoy.map(r -> "CHECKED_IN".equalsIgnoreCase(r.getEstadoEstadia())).orElse(false);
        if ("Libre".equalsIgnoreCase(estadoEfectivo) && reservaHoy.isPresent()) {
            estadoEfectivo = "Ocupada";
            ocupadaReal = true;
        }

        String limpieza = "";
        if (ocupadaReal) {
            limpieza = "bloqueada";
        } else if ("Limpieza".equalsIgnoreCase(estadoEfectivo)) {
            limpieza = "pendiente";
        } else if (seleccionadas.contains(num) && reg != null) {
            limpieza = reg.isLimpiada() ? "limpiada" : "pendiente";
        }

        return new HabitacionPlanoDTO(
                h.getId(),
                h.getTipo(),
                h.getPisoSeguro(),
                num,
                h.getAla(),
                h.getVista(),
                h.getAreaM2(),
                h.getCapacidad(),
                h.getPrecioNoche(),
                h.getDescripcion(),
                estadoEfectivo,
                limpieza,
                reservaHoy.map(ReservaEntity::getNombre).orElse(""),
                reservaHoy.map(ReservaEntity::getCodigo).orElse(""),
                reservaHoy.map(ReservaEntity::getEstadoEstadia).orElse("")
        );
    }
}
