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
 * SRP: Gestiona el flujo diario de limpieza en producción (Supabase).
 * Regla hotelera:
 * - Si la habitación está ocupada por un huésped (estado Ocupada o reserva CHECKED_IN),
 *   la limpieza permanece BLOQUEADA hasta que se registre el Check-out.
 * - Recién al registrar el Check-out (o pasar la habitación a estado Limpieza)
 *   se habilita automáticamente como PENDIENTE.
 * - Al completar la limpieza, la habitación vuelve a estado Libre.
 */
@Service
public class LimpiezaService {

    private static final DateTimeFormatter FORMATO_HORA = DateTimeFormatter.ofPattern("HH:mm");

    public record LimpiezaItem(String id, String tipo, int piso, int numero, String ala, String estado,
                               String limpieza, int prioridad, String horaInicio, String horaFin,
                               String estadoFlujo, boolean bloqueada, String motivoBloqueo, String huespedActual) {}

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
        List<ReservaEntity> todasReservas = reservaRepo.findAll();

        Map<Integer, LimpiezaDiariaEntity> estadoBd = limpiezaRepo.findByFecha(hoy).stream()
                .collect(Collectors.toMap(LimpiezaDiariaEntity::getNumero, e -> e, (a, b) -> a));

        List<LimpiezaItem> resultado = new ArrayList<>();
        for (HabitacionEntity h : habs) {
            int num = h.getNumeroSeguro();
            Optional<ReservaEntity> resOcupando = buscarReservaOcupando(h, todasReservas);
            boolean ocupada = estaOcupadaPorHuesped(h, resOcupando);
            LimpiezaDiariaEntity reg = estadoBd.get(num);
            boolean enLimpieza = "Limpieza".equalsIgnoreCase(h.getEstado());
            boolean tieneRegistroHoy = reg != null;

            // Solo mostrar habitaciones relevantes en producción:
            // 1) En estado Limpieza (post Check-out), 2) Ocupadas (bloqueadas hasta Check-out),
            // 3) Con registro de limpieza hoy (en curso o ya limpiadas).
            if (!enLimpieza && !ocupada && !tieneRegistroHoy) {
                continue;
            }

            if (ocupada) {
                String huesped = resOcupando.map(ReservaEntity::getNombre).orElse("Huésped alojado");
                resultado.add(new LimpiezaItem(
                        h.getId(), h.getTipo(), h.getPisoSeguro(), num, h.getAla(), "Ocupada",
                        "bloqueada", 3, "", "", "bloqueada", true,
                        "Ocupada por " + huesped + ". Se habilitará automáticamente tras el Check-out.",
                        huesped
                ));
                continue;
            }

            boolean limpiada = reg != null && reg.isLimpiada() && !enLimpieza;
            String inicio = reg != null && reg.getHoraInicio() != null ? reg.getHoraInicio() : "";
            String fin = reg != null && reg.getHoraFin() != null ? reg.getHoraFin() : "";
            String flujo = limpiada
                    ? "completada"
                    : (reg != null && "en_curso".equalsIgnoreCase(reg.getEstadoFlujo()) ? "en_curso" : "pendiente");
            int prioridad = limpiada ? 4 : ("en_curso".equals(flujo) ? 1 : 2);

            resultado.add(new LimpiezaItem(
                    h.getId(), h.getTipo(), h.getPisoSeguro(), num, h.getAla(), h.getEstado(),
                    limpiada ? "limpiada" : "pendiente", prioridad, inicio, fin,
                    flujo, false, "", ""
            ));
        }

        return resultado.stream()
                .sorted(Comparator.comparingInt(LimpiezaItem::prioridad).thenComparingInt(LimpiezaItem::numero))
                .toList();
    }

    public LimpiezaItem actualizarLimpieza(int numero, boolean limpiada, String nuevoFlujo) {
        HabitacionEntity entity = habitacionRepo.findAll().stream()
                .filter(h -> h.getNumeroSeguro() == numero)
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("Habitación no encontrada: " + numero));

        List<ReservaEntity> todasReservas = reservaRepo.findAll();
        Optional<ReservaEntity> resOcupando = buscarReservaOcupando(entity, todasReservas);
        if (estaOcupadaPorHuesped(entity, resOcupando)) {
            String huesped = resOcupando.map(ReservaEntity::getNombre).orElse("un huésped");
            throw new IllegalStateException("La habitación " + entity.getId() + " está ocupada por " + huesped
                    + ". La limpieza está bloqueada hasta que se registre el Check-out.");
        }

        LocalDate hoy = LocalDate.now(clock);
        String clave = hoy + "_" + entity.getId();
        LimpiezaDiariaEntity reg = limpiezaRepo.findById(clave)
                .orElseGet(() -> new LimpiezaDiariaEntity(clave, hoy, entity.getId(), numero));

        reg.setLimpiada(limpiada);
        if ("en_curso".equals(nuevoFlujo)) {
            if (reg.getHoraInicio() == null || reg.getHoraInicio().isBlank()) {
                reg.setHoraInicio(LocalTime.now(clock).format(FORMATO_HORA));
            }
            reg.setLimpiada(false);
            reg.setEstadoFlujo("en_curso");
            entity.setEstado("Limpieza");
            habitacionRepo.save(entity);
        } else if ("completada".equals(nuevoFlujo) || limpiada) {
            if (reg.getHoraInicio() == null || reg.getHoraInicio().isBlank()) {
                reg.setHoraInicio(LocalTime.now(clock).format(FORMATO_HORA));
            }
            reg.setLimpiada(true);
            reg.setEstadoFlujo("completada");
            reg.setHoraFin(LocalTime.now(clock).format(FORMATO_HORA));
            if ("Limpieza".equalsIgnoreCase(entity.getEstado())) {
                entity.setEstado("Libre");
                habitacionRepo.save(entity);
            }
        } else {
            reg.setLimpiada(false);
            reg.setEstadoFlujo("pendiente");
            reg.setHoraFin(null);
            entity.setEstado("Limpieza");
            habitacionRepo.save(entity);
        }
        reg.setActualizadoEn(LocalDateTime.now(clock));
        limpiezaRepo.save(reg);

        boolean completada = reg.isLimpiada();
        int prioridad = completada ? 4 : ("en_curso".equals(reg.getEstadoFlujo()) ? 1 : 2);
        return new LimpiezaItem(
                entity.getId(), entity.getTipo(), entity.getPisoSeguro(), entity.getNumeroSeguro(),
                entity.getAla(), entity.getEstado(),
                completada ? "limpiada" : "pendiente", prioridad,
                reg.getHoraInicio() != null ? reg.getHoraInicio() : "",
                reg.getHoraFin() != null ? reg.getHoraFin() : "",
                reg.getEstadoFlujo() != null ? reg.getEstadoFlujo() : "pendiente",
                false, "", ""
        );
    }

    /** Selecciona habitaciones que realmente requieren limpieza hoy (solo post Check-out o estado Limpieza). */
    public Set<Integer> seleccionarHabitacionesLimpieza(List<HabitacionEntity> habitaciones,
                                                        LocalDate hoy,
                                                        List<ReservaEntity> activasHoy) {
        Set<Integer> seleccionadas = new HashSet<>();
        for (HabitacionEntity h : habitaciones) {
            if ("Limpieza".equalsIgnoreCase(h.getEstado())) {
                seleccionadas.add(h.getNumeroSeguro());
            }
        }
        return seleccionadas;
    }

    public boolean estaOcupadaPorHuesped(HabitacionEntity h, Optional<ReservaEntity> resOcupando) {
        return "Ocupada".equalsIgnoreCase(h.getEstado()) || resOcupando.isPresent();
    }

    public Optional<ReservaEntity> buscarReservaOcupando(HabitacionEntity h, List<ReservaEntity> reservas) {
        if (reservas == null || h == null) return Optional.empty();
        return reservas.stream()
                .filter(r -> !"Cancelada".equalsIgnoreCase(r.getEstado()))
                .filter(r -> h.getId().equalsIgnoreCase(r.getNumeroHabitacion()))
                .filter(r -> "CHECKED_IN".equalsIgnoreCase(r.getEstadoEstadia()))
                .findFirst();
    }
}
