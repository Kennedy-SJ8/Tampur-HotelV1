package com.hoteltampur.pagos.model;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PostLoad;
import jakarta.persistence.PostPersist;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import org.springframework.data.domain.Persistable;

import java.time.LocalDateTime;
import java.time.ZoneId;

@Entity
@Table(name = "pagos")
public class PagoEntity implements Persistable<String> {

    private static final ZoneId ZONA_LIMA = ZoneId.of("America/Lima");

    @Id
    private String id;
    private String codigoReserva;
    private String metodo;
    private String estado;
    private String voucher;
    private Double monto;
    private LocalDateTime creadoEn;

    @Transient
    private boolean nuevo = true;

    public PagoEntity() {}

    public PagoEntity(String id, String codigoReserva, String metodo, String estado, String voucher, Double monto) {
        this.id = id;
        this.codigoReserva = codigoReserva;
        this.metodo = metodo;
        this.estado = estado;
        this.voucher = voucher;
        this.monto = monto;
        this.creadoEn = LocalDateTime.now(ZONA_LIMA);
        this.nuevo = true;
    }

    @Override
    public String getId() { return id; }

    @Override
    public boolean isNew() { return nuevo; }

    @PostLoad
    @PostPersist
    public void marcarComoPersistida() { this.nuevo = false; }

    public void setId(String id) { this.id = id; }

    public String getCodigoReserva() { return codigoReserva; }
    public void setCodigoReserva(String codigoReserva) { this.codigoReserva = codigoReserva; }

    public String getMetodo() { return metodo; }
    public void setMetodo(String metodo) { this.metodo = metodo; }

    public String getEstado() { return estado; }
    public void setEstado(String estado) { this.estado = estado; }

    public String getVoucher() { return voucher; }
    public void setVoucher(String voucher) { this.voucher = voucher; }

    public Double getMonto() { return monto; }
    public void setMonto(Double monto) { this.monto = monto; }

    public LocalDateTime getCreadoEn() { return creadoEn; }
    public void setCreadoEn(LocalDateTime creadoEn) { this.creadoEn = creadoEn; }
}
