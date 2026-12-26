package com.hoteltampur.reservas.service;

import com.hoteltampur.reservas.model.ReservaEntity;
import com.hoteltampur.reservas.repository.ReservaRepository;
import org.springframework.stereotype.Component;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Optional;

/**
 * SRP: Resuelve una reserva a partir de cualquier formato de código QR escaneado
 * (URL con ?pase=..., payload TAMPUR:V1:..., token TMPQR-... o código TMP-...).
 */
@Component
public class QrTokenParser {

    private final ReservaRepository reservaRepo;

    public QrTokenParser(ReservaRepository reservaRepo) {
        this.reservaRepo = reservaRepo;
    }

    public Optional<ReservaEntity> resolver(String rawInput) {
        if (rawInput == null || rawInput.isBlank()) {
            return Optional.empty();
        }
        String valor = rawInput.trim();

        int idxPase = valor.indexOf("pase=");
        if (idxPase >= 0) {
            String sub = valor.substring(idxPase + 5);
            int amp = sub.indexOf('&');
            if (amp >= 0) sub = sub.substring(0, amp);
            valor = URLDecoder.decode(sub, StandardCharsets.UTF_8).trim();
        }

        if (valor.startsWith("TAMPUR:")) {
            String[] partes = valor.split(":");
            if (partes.length >= 4 && !partes[3].isBlank()) {
                Optional<ReservaEntity> byToken = reservaRepo.findByQrToken(partes[3].trim());
                if (byToken.isPresent()) return byToken;
            }
            if (partes.length >= 3 && !partes[2].isBlank()) {
                Optional<ReservaEntity> byCode = reservaRepo.findByCodigoIgnoreCase(partes[2].trim());
                if (byCode.isPresent()) return byCode;
            }
        }

        Optional<ReservaEntity> byToken = reservaRepo.findByQrToken(valor);
        if (byToken.isPresent()) return byToken;

        return reservaRepo.findByCodigoIgnoreCase(valor);
    }
}
