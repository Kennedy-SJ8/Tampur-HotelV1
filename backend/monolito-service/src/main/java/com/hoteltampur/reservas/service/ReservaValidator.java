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

    private static final Pattern PATRON_DNI_PERU = Pattern.compile("^\\d{8}$");
    private static final Pattern PATRON_RUC_PERU = Pattern.compile("^(10|15|17|20)\\d{9}$");
    private static final Pattern PATRON_CE = Pattern.compile("^[A-Za-z0-9]{8,12}$");
    private static final Pattern PATRON_PASAPORTE = Pattern.compile("^[A-Za-z0-9\\-]{6,15}$");
    private static final Pattern PATRON_TEL_PERU = Pattern.compile("^(\\+?51)?9\\d{8}$");
    private static final Pattern PATRON_TEL_INTL = Pattern.compile("^\\+[1-9]\\d{7,14}$");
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
        String doc = r.dni() == null ? "" : r.dni().trim();
        String tipoDoc = r.tipoDocumento() == null ? "" : r.tipoDocumento().trim().toUpperCase();
        if (esVacio(doc)) {
            errores.add("Debe ingresar su documento de identidad (DNI, RUC, Pasaporte o CE).");
        } else if ("DNI".equals(tipoDoc) && !PATRON_DNI_PERU.matcher(doc).matches()) {
            errores.add("El DNI peruano debe tener exactamente 8 dígitos numéricos.");
        } else if ("RUC".equals(tipoDoc) && !PATRON_RUC_PERU.matcher(doc).matches()) {
            errores.add("El RUC debe tener 11 dígitos numéricos (iniciando con 10, 15, 17 o 20).");
        } else if ("CE".equals(tipoDoc) && !PATRON_CE.matcher(doc).matches()) {
            errores.add("El Carnet de Extranjería (CE) debe tener entre 8 y 12 caracteres alfanuméricos.");
        } else if ("PASAPORTE".equals(tipoDoc) && !PATRON_PASAPORTE.matcher(doc).matches()) {
            errores.add("El Pasaporte extranjero debe tener entre 6 y 15 caracteres (letras, números o guion).");
        } else if (!PATRON_PASAPORTE.matcher(doc).matches()) {
            errores.add("El documento ingresado no es válido (DNI 8 dígitos, RUC 11, CE 8-12 o Pasaporte 6-15).");
        }
        if (!esVacio(r.telefono())) {
            String telLimpio = r.telefono().trim().replaceAll("[\\s\\-()]", "");
            boolean esExtranjero = "PASAPORTE".equals(tipoDoc) || "CE".equals(tipoDoc);
            boolean telPeruValido = PATRON_TEL_PERU.matcher(telLimpio).matches();
            boolean telIntlValido = PATRON_TEL_INTL.matcher(telLimpio).matches() && !telLimpio.startsWith("+51");
            if (!telPeruValido && !telIntlValido) {
                errores.add(esExtranjero
                        ? "El teléfono extranjero debe iniciar con '+' y código de país (ej. +56 9 1234 5678) o ser celular de Perú de 9 dígitos empezando con 9."
                        : "El celular peruano debe tener exactamente 9 dígitos y empezar con 9 (ej. 943 370 504).");
            }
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
