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
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;

/**
 * SRP: Gestiona el flujo diario de limpieza persistido en Supabase.
 */
@Service
public class LimpiezaService {

    private static final DateTimeFormatter FORMATO_HORA = DateTimeFormatter.ofPattern("HH:mm");
    private static final double PROBABILIDAD_LIMPIEZA = 0.35;

    public record LimpiezaItem(String id, String tipo, int piso, int numero, String ala, String estado,
                               String limpieza, int prioridad, String horaInicio, String horaFin, String estadoFlujo) {}

    private final HabitacionRepository habitacionRepo;
    private final ReservaRepository reservaRepo;
    private final LimpiezaDiariaRepository limpiezaRepo;
    private final Clock clock;

    public LimpiezaService(HabitacionRepository habitacionRepo,
                           ReservaRepository reservaRepo,
                           LimpiezaDiariaRepository limpiezaRepo,
                           Clock clock) {
        this.habitacionRepo = habitacionRepo;
        this.reservaRepo = reservaRepo;
        this.limpiezaRepo = limpiezaRepo;
        this.clock = clock;
    }

    public List<LimpiezaItem> listarLimpiezaDeHoy() {
        List<HabitacionEntity> habs = habitacionRepo.findAll();
        LocalDate hoy = LocalDate.now(clock);
        List<ReservaEntity> activasHoy = reservaRepo.findActivasEnRango(hoy, hoy);

        Map<Integer, LimpiezaDiariaEntity> estadoBd = limpiezaRepo.findByFecha(hoy).stream()
                .collect(Collectors.toMap(LimpiezaDiariaEntity::getNumero, e -> e, (a, b) -> a));

        Set<Integer> seleccionadas = seleccionarHabitacionesLimpieza(habs, hoy, activasHoy);
        seleccionadas.addAll(estadoBd.keySet());

        return habs.stream()
                .filter(h -> seleccionadas.contains(h.getNumeroSeguro()))
                .map(h -> {
                    int num = h.getNumeroSeguro();
                    LimpiezaDiariaEntity reg = estadoBd.get(num);
                    boolean limpiada = reg != null && reg.isLimpiada();
                    int prioridad = calcularPrioridad(h, num, hoy, activasHoy);
                    String inicio = reg != null && reg.getHoraInicio() != null ? reg.getHoraInicio() : "";
                    String fin = reg != null && reg.getHoraFin() != null ? reg.getHoraFin() : "";
                    String flujo = limpiada ? "completada"
                            : (reg != null && reg.getEstadoFlujo() != null ? reg.getEstadoFlujo() : "pendiente");
                    return new LimpiezaItem(h.getId(), h.getTipo(), h.getPisoSeguro(), num, h.getAla(), h.getEstado(),
                            limpiada ? "limpiada" : "pendiente", prioridad, inicio, fin, flujo);
                })
                .sorted(Comparator.comparingInt(LimpiezaItem::prioridad).thenComparingInt(LimpiezaItem::numero))
                .toList();
    }

    public LimpiezaItem actualizarLimpieza(int numero, boolean limpiada, String nuevoFlujo) {
        HabitacionEntity entity = habitacionRepo.findAll().stream()
                .filter(h -> h.getNumeroSeguro() == numero)
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("Habitación no encontrada: " + numero));

        LocalDate hoy = LocalDate.now(clock);
        String clave = hoy + "_" + entity.getId();
        LimpiezaDiariaEntity reg = limpiezaRepo.findById(clave)
                .orElseGet(() -> new LimpiezaDiariaEntity(clave, hoy, entity.getId(), numero));

        reg.setLimpiada(limpiada);
        if ("en_curso".equals(nuevoFlujo)) {
            if (reg.getHoraInicio() == null || reg.getHoraInicio().isBlank()) {
                reg.setHoraInicio(LocalTime.now(clock).format(FORMATO_HORA));
            }
            reg.setEstadoFlujo("en_curso");
            entity.setEstado("Limpieza");
            habitacionRepo.save(entity);
        } else if ("completada".equals(nuevoFlujo) || limpiada) {
            reg.setLimpiada(true);
            reg.setEstadoFlujo("completada");
            reg.setHoraFin(LocalTime.now(clock).format(FORMATO_HORA));
            if ("Limpieza".equalsIgnoreCase(entity.getEstado())) {
                List<ReservaEntity> activasHoy = reservaRepo.findActivasEnRango(hoy, hoy);
                boolean ocupadaHoy = activasHoy.stream()
                        .filter(r -> entity.getId().equalsIgnoreCase(r.getNumeroHabitacion()))
                        .filter(r -> !"CHECKED_OUT".equalsIgnoreCase(r.getEstadoEstadia()))
                        .anyMatch(r -> !hoy.isBefore(r.getFechaEntrada()) && hoy.isBefore(r.getFechaSalida()));
                entity.setEstado(ocupadaHoy ? "Ocupada" : "Libre");
                habitacionRepo.save(entity);
            }
        } else {
            reg.setEstadoFlujo("pendiente");
        }
        reg.setActualizadoEn(LocalDateTime.now(clock));
        limpiezaRepo.save(reg);

        List<ReservaEntity> activasHoy = reservaRepo.findActivasEnRango(hoy, hoy);
        int prioridad = calcularPrioridad(entity, numero, hoy, activasHoy);
        return new LimpiezaItem(
                entity.getId(), entity.getTipo(), entity.getPisoSeguro(), entity.getNumeroSeguro(),
                entity.getAla(), entity.getEstado(),
                reg.isLimpiada() ? "limpiada" : "pendiente", prioridad,
                reg.getHoraInicio() != null ? reg.getHoraInicio() : "",
                reg.getHoraFin() != null ? reg.getHoraFin() : "",
                reg.getEstadoFlujo() != null ? reg.getEstadoFlujo() : "pendiente"
        );
    }

    public Set<Integer> seleccionarHabitacionesLimpieza(List<HabitacionEntity> habitaciones,
                                                        LocalDate hoy,
                                                        List<ReservaEntity> activasHoy) {
        Random azar = new Random(hoy.toEpochDay());
        Set<Integer> seleccionadas = new HashSet<>();
        for (HabitacionEntity h : habitaciones) {
            int num = h.getNumeroSeguro();
            if ("Limpieza".equalsIgnoreCase(h.getEstado())
                    || tieneMovimientoHoy(h.getId(), hoy, activasHoy)
                    || azar.nextDouble() < PROBABILIDAD_LIMPIEZA) {
                seleccionadas.add(num);
            }
        }
        List<HabitacionEntity> ordenadas = new ArrayList<>(habitaciones);
        Collections.shuffle(ordenadas, azar);
        for (HabitacionEntity h : ordenadas) {
            if (seleccionadas.size() >= Math.min(8, habitaciones.size())) break;
            seleccionadas.add(h.getNumeroSeguro());
        }
        return seleccionadas;
    }

    private boolean tieneMovimientoHoy(String idHab, LocalDate hoy, List<ReservaEntity> activasHoy) {
        return activasHoy.stream()
                .filter(r -> idHab.equalsIgnoreCase(r.getNumeroHabitacion()))
                .anyMatch(r -> hoy.equals(r.getFechaSalida()) || hoy.equals(r.getFechaEntrada()));
    }

    private int calcularPrioridad(HabitacionEntity h, int numero, LocalDate hoy, List<ReservaEntity> activasHoy) {
        if ("Limpieza".equalsIgnoreCase(h.getEstado()) || tieneMovimientoHoy(h.getId(), hoy, activasHoy)) {
            return 1;
        }
        return (numero % 2 == 0) ? 2 : 3;
    }
}
