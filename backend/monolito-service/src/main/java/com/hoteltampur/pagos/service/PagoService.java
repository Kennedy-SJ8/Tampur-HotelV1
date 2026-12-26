package com.hoteltampur.pagos.service;

import com.hoteltampur.pagos.controller.PagosController.Pago;
import com.hoteltampur.pagos.controller.PagosController.PagoRequest;
import com.hoteltampur.pagos.model.PagoEntity;
import com.hoteltampur.pagos.repository.PagoRepository;
import com.hoteltampur.pagos.strategy.MetodoPagoStrategy;
import com.hoteltampur.reservas.model.ReservaEntity;
import com.hoteltampur.reservas.repository.ReservaRepository;
import com.hoteltampur.shared.port.NotificacionPagoPort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * SRP + OCP + DIP: Procesa pagos delegando reglas de cada método a MetodoPagoStrategy
 * y las notificaciones al puerto NotificacionPagoPort.
 */
@Service
public class PagoService {

    private final PagoRepository pagoRepo;
    private final ReservaRepository reservaRepo;
    private final List<MetodoPagoStrategy> estrategias;
    private final NotificacionPagoPort notificacionPagoPort;

    public PagoService(PagoRepository pagoRepo,
                       ReservaRepository reservaRepo,
                       List<MetodoPagoStrategy> estrategias,
                       NotificacionPagoPort notificacionPagoPort) {
        this.pagoRepo = pagoRepo;
        this.reservaRepo = reservaRepo;
        this.estrategias = estrategias;
        this.notificacionPagoPort = notificacionPagoPort;
    }

    @Transactional
    public Pago procesar(PagoRequest r) {
        if (r == null || r.codigoReserva() == null || r.codigoReserva().isBlank()) {
            throw new IllegalArgumentException("El código de reserva es obligatorio.");
        }

        ReservaEntity reserva = reservaRepo.findByCodigoIgnoreCase(r.codigoReserva().trim())
                .orElseThrow(() -> new IllegalArgumentException("La reserva indicada no existe."));

        String metodo = (r.metodo() == null || r.metodo().isBlank())
                ? "efectivo" : r.metodo().trim().toLowerCase();

        MetodoPagoStrategy estrategia = estrategias.stream()
                .filter(e -> e.soporta(metodo))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("Método de pago no soportado: " + metodo));

        String estado = estrategia.determinarEstado(r.voucherUrl());
        String id = UUID.randomUUID().toString();
        String voucher = "VCH-" + id.substring(0, 8).toUpperCase();
        double montoVerificado = reserva.getTotal();

        PagoEntity entity = new PagoEntity(id, reserva.getCodigo(), metodo, estado, voucher, montoVerificado);
        pagoRepo.save(entity);

        if (estrategia.requiereCorreoInmediato()) {
            String correo = reserva.getCorreo() != null ? reserva.getCorreo() : r.correo();
            String nombre = reserva.getNombre() != null ? reserva.getNombre() : r.nombre();
            notificacionPagoPort.enviarConfirmacionPago(correo, nombre, reserva.getCodigo(), voucher, metodo, montoVerificado, estado);
        }

        return new Pago(entity.getId(), entity.getCodigoReserva(), entity.getMetodo(),
                entity.getEstado(), entity.getVoucher(), entity.getMonto());
    }

    public Optional<Pago> buscarPorId(String id) {
        return pagoRepo.findById(id)
                .map(e -> new Pago(e.getId(), e.getCodigoReserva(), e.getMetodo(),
                        e.getEstado(), e.getVoucher(), e.getMonto()));
    }
}
