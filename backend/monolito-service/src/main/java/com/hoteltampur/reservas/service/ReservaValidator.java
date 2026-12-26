package com.hoteltampur.reservas.service;

import com.hoteltampur.reservas.model.ReservaRequest;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * SRP: Valida exclusivamente las reglas de negocio de una reserva.
 */
@Component
public class ReservaValidator {

    private static final Pattern PATRON_DNI = Pattern.compile("^[A-Za-z0-9]{6,12}$");
    private static final Pattern PATRON_CORREO = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");
    private static final Set<String> TIPOS_VALIDOS = Set.of("Simple", "Matrimonial", "Queen", "King");

    private final Clock clock;

    public ReservaValidator(Clock clock) {
        this.clock = clock;
    }

    public List<String> validar(ReservaRequest r) {
        List<String> errores = new ArrayList<>();
        if (r == null) {
            errores.add("Datos de reserva inválidos.");
            return errores;
        }
        if (esVacio(r.nombre()) || r.nombre().trim().length() < 3) {
            errores.add("El nombre completo es obligatorio (mínimo 3 caracteres).");
        }
        if (esVacio(r.dni()) || !PATRON_DNI.matcher(r.dni().trim()).matches()) {
            errores.add("El DNI (8 dígitos), RUC (11 dígitos) o pasaporte (6-12 alfanuméricos) no es válido.");
        }
        if (!esVacio(r.correo()) && !PATRON_CORREO.matcher(r.correo().trim()).matches()) {
            errores.add("El correo no tiene un formato válido.");
        }
        if (esVacio(r.tipoHabitacion()) || !TIPOS_VALIDOS.contains(r.tipoHabitacion())) {
            errores.add("El tipo de habitación no es válido.");
        }
        int maxHuespedes = "Simple".equals(r.tipoHabitacion()) ? 1 : 2;
        int huespedes = r.huespedes() != null ? r.huespedes() : 1;
        if (huespedes < 1 || huespedes > maxHuespedes) {
            errores.add("La habitación " + r.tipoHabitacion() + " admite máximo " + maxHuespedes
                    + " huésped" + (maxHuespedes > 1 ? "es" : "") + ".");
        }
        LocalDate hoy = LocalDate.now(clock);
        if (r.fechaEntrada() == null || r.fechaSalida() == null) {
            errores.add("Debe indicar fecha de llegada y de salida.");
        } else {
            if (r.fechaEntrada().isBefore(hoy)) {
                errores.add("La fecha de llegada no puede ser anterior a hoy.");
            }
            if (!r.fechaSalida().isAfter(r.fechaEntrada())) {
                errores.add("La fecha de salida debe ser posterior a la de llegada.");
            }
            if (ChronoUnit.DAYS.between(r.fechaEntrada(), r.fechaSalida()) > 90) {
                errores.add("La estadía máxima por reserva web es de 90 noches.");
            }
        }
        return errores;
    }

    private boolean esVacio(String v) {
        return v == null || v.isBlank();
    }
}
