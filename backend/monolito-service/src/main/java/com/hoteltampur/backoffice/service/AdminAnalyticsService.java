package com.hoteltampur.backoffice.service;

import com.hoteltampur.backoffice.service.OcupacionService.HabitacionPlanoDTO;
import com.hoteltampur.reservas.model.ReservaEntity;
import com.hoteltampur.reservas.repository.EventoQrRepository;
import com.hoteltampur.reservas.repository.ReservaRepository;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

/**
 * SRP: Analítica hotelera ejecutiva para el Panel Admin (ADR, RevPAR, ocupación por piso,
 * distribución por categoría/método de pago, conteo QR y exportación CSV segura).
 */
@Service
public class AdminAnalyticsService {

    private final ReservaRepository reservaRepo;
    private final OcupacionService ocupacionService;
    private final EventoQrRepository eventoQrRepo;
    private final Clock clock;

    public AdminAnalyticsService(ReservaRepository reservaRepo,
                                 OcupacionService ocupacionService,
                                 EventoQrRepository eventoQrRepo,
                                 Clock clock) {
        this.reservaRepo = reservaRepo;
        this.ocupacionService = ocupacionService;
        this.eventoQrRepo = eventoQrRepo;
        this.clock = clock;
    }

    public Map<String, Object> construirDashboardEjecutivo() {
        LocalDate hoy = LocalDate.now(clock);
        LocalDateTime inicioDia = hoy.atStartOfDay();
        LocalDateTime finDia = hoy.atTime(23, 59, 59);

        List<HabitacionPlanoDTO> plano = ocupacionService.obtenerPlanoCompleto();
        List<ReservaEntity> todas = reservaRepo.findAll();

        int totalHabs = Math.max(1, plano.size());
        long habsOcupadas = plano.stream().filter(h -> "Ocupada".equalsIgnoreCase(h.estado())).count();
        long habsLibres = plano.stream().filter(h -> "Libre".equalsIgnoreCase(h.estado())).count();
        long habsLimpieza = plano.stream().filter(h -> "Limpieza".equalsIgnoreCase(h.estado())).count();
        long habsMant = plano.stream().filter(h -> "Mantenimiento".equalsIgnoreCase(h.estado())).count();
        double ocupacionPct = Math.round((habsOcupadas * 1000.0) / totalHabs) / 10.0;

        List<ReservaEntity> confirmadas = todas.stream()
                .filter(r -> "Confirmada".equalsIgnoreCase(r.getEstado()))
                .toList();
        List<ReservaEntity> pendientes = todas.stream()
                .filter(r -> "Pendiente".equalsIgnoreCase(r.getEstado()))
                .toList();
        List<ReservaEntity> canceladas = todas.stream()
                .filter(r -> "Cancelada".equalsIgnoreCase(r.getEstado()))
                .toList();

        double ingresosConfirmados = confirmadas.stream().mapToDouble(ReservaEntity::getTotal).sum();
        double ingresosPendientes = pendientes.stream().mapToDouble(ReservaEntity::getTotal).sum();
        int nochesVendidas = confirmadas.stream().mapToInt(r -> Math.max(1, r.getNoches())).sum();

        // KPIs hoteleros estándar:
        // ADR = Ingresos confirmados / Noches vendidas
        // RevPAR = ADR * (Tasa de ocupación actual)
        double adr = nochesVendidas > 0 ? Math.round((ingresosConfirmados / nochesVendidas) * 100.0) / 100.0 : 0.0;
        double revpar = Math.round((adr * (ocupacionPct / 100.0)) * 100.0) / 100.0;

        // Ingresos por categoría
        Map<String, Double> ingresosPorCategoria = new LinkedHashMap<>();
        for (String cat : List.of("Simple", "Matrimonial", "Queen", "King")) {
            double sum = confirmadas.stream()
                    .filter(r -> cat.equalsIgnoreCase(r.getTipoHabitacion()))
                    .mapToDouble(ReservaEntity::getTotal)
                    .sum();
            ingresosPorCategoria.put(cat, Math.round(sum * 100.0) / 100.0);
        }

        // Ingresos por método de pago
        Map<String, Double> ingresosPorMetodo = new LinkedHashMap<>();
        for (String met : List.of("yape", "plin", "efectivo", "tarjeta")) {
            double sum = confirmadas.stream()
                    .filter(r -> met.equalsIgnoreCase(r.getMetodoPago() == null ? "efectivo" : r.getMetodoPago()))
                    .mapToDouble(ReservaEntity::getTotal)
                    .sum();
            ingresosPorMetodo.put(met, Math.round(sum * 100.0) / 100.0);
        }

        // Ocupación por piso (1–4)
        Map<Integer, List<HabitacionPlanoDTO>> porPiso = plano.stream()
                .collect(Collectors.groupingBy(HabitacionPlanoDTO::piso, TreeMap::new, Collectors.toList()));
        List<Map<String, Object>> pisosResumen = new ArrayList<>();
        porPiso.forEach((piso, lista) -> {
            long ocu = lista.stream().filter(h -> "Ocupada".equalsIgnoreCase(h.estado())).count();
            long lib = lista.stream().filter(h -> "Libre".equalsIgnoreCase(h.estado())).count();
            long limp = lista.stream().filter(h -> "Limpieza".equalsIgnoreCase(h.estado())).count();
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("piso", piso);
            row.put("total", lista.size());
            row.put("ocupadas", ocu);
            row.put("libres", lib);
            row.put("limpieza", limp);
            row.put("ocupacionPct", lista.isEmpty() ? 0 : Math.round((ocu * 100.0) / lista.size()));
            pisosResumen.add(row);
        });

        // Contadores QR en vivo
        long checkinsHoy = eventoQrRepo.countByTipoEventoAndCreadoEnBetween("CHECK_IN", inicioDia, finDia);
        long checkoutsHoy = eventoQrRepo.countByTipoEventoAndCreadoEnBetween("CHECK_OUT", inicioDia, finDia);
        long alojadosAhora = todas.stream()
                .filter(r -> !"Cancelada".equalsIgnoreCase(r.getEstado()))
                .filter(r -> "CHECKED_IN".equalsIgnoreCase(r.getEstadoEstadia()))
                .count();
        long personasAhora = todas.stream()
                .filter(r -> !"Cancelada".equalsIgnoreCase(r.getEstado()))
                .filter(r -> "CHECKED_IN".equalsIgnoreCase(r.getEstadoEstadia()))
                .mapToLong(r -> Math.max(1, r.getHuespedes()))
                .sum();

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("fecha", hoy.toString());
        out.put("totalHabitaciones", plano.size());
        out.put("habitacionesOcupadas", habsOcupadas);
        out.put("habitacionesLibres", habsLibres);
        out.put("habitacionesLimpieza", habsLimpieza);
        out.put("habitacionesMantenimiento", habsMant);
        out.put("ocupacionPct", ocupacionPct);
        out.put("adr", adr);
        out.put("revpar", revpar);
        out.put("ingresosConfirmados", Math.round(ingresosConfirmados * 100.0) / 100.0);
        out.put("ingresosPendientes", Math.round(ingresosPendientes * 100.0) / 100.0);
        out.put("totalReservas", todas.size());
        out.put("reservasConfirmadas", confirmadas.size());
        out.put("reservasPendientes", pendientes.size());
        out.put("reservasCanceladas", canceladas.size());
        out.put("checkinsQrHoy", checkinsHoy);
        out.put("checkoutsQrHoy", checkoutsHoy);
        out.put("alojadosAhora", alojadosAhora);
        out.put("personasAhora", personasAhora);
        out.put("ingresosPorCategoria", ingresosPorCategoria);
        out.put("ingresosPorMetodo", ingresosPorMetodo);
        out.put("ocupacionPorPiso", pisosResumen);
        return out;
    }

    /** Exportación CSV protegida contra CSV Formula Injection (=, +, -, @). */
    public String exportarReservasCsv() {
        StringBuilder sb = new StringBuilder("\uFEFF");
        sb.append("Codigo,Huesped,TipoDoc,Documento,VerificadoDecolecta,TipoHabitacion,Habitacion,Llegada,Salida,Noches,Huespedes,TotalPEN,MetodoPago,Estado,EstadoEstadiaQR,CheckInReal,CheckOutReal\n");
        List<ReservaEntity> todas = reservaRepo.findAll().stream()
                .sorted(Comparator.comparing(ReservaEntity::getCreadoEn, Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();
        for (ReservaEntity r : todas) {
            sb.append(csvCell(r.getCodigo())).append(',')
              .append(csvCell(r.getNombre())).append(',')
              .append(csvCell(r.getTipoDocumento())).append(',')
              .append(csvCell(r.getDni())).append(',')
              .append(csvCell(Boolean.TRUE.equals(r.getDocumentoVerificado()) ? "SI" : "NO")).append(',')
              .append(csvCell(r.getTipoHabitacion())).append(',')
              .append(csvCell(r.getNumeroHabitacion())).append(',')
              .append(csvCell(r.getFechaEntrada())).append(',')
              .append(csvCell(r.getFechaSalida())).append(',')
              .append(r.getNoches()).append(',')
              .append(Math.max(1, r.getHuespedes())).append(',')
              .append(String.format(Locale.US, "%.2f", r.getTotal())).append(',')
              .append(csvCell(r.getMetodoPago())).append(',')
              .append(csvCell(r.getEstado())).append(',')
              .append(csvCell(r.getEstadoEstadia())).append(',')
              .append(csvCell(r.getCheckinRealEn())).append(',')
              .append(csvCell(r.getCheckoutRealEn())).append('\n');
        }
        return sb.toString();
    }

    private String csvCell(Object value) {
        if (value == null) return "\"\"";
        String s = value.toString();
        if (!s.isEmpty() && ("=+-@\t\r".indexOf(s.charAt(0)) >= 0)) {
            s = "'" + s; // Previene CSV Formula Injection en Excel
        }
        return "\"" + s.replace("\"", "\"\"") + "\"";
    }
}
