package com.hoteltampur.reservas.config;

import com.hoteltampur.backoffice.model.UsuarioAdminEntity;
import com.hoteltampur.backoffice.repository.UsuarioAdminRepository;
import com.hoteltampur.reservas.model.HabitacionEntity;
import com.hoteltampur.reservas.model.ReservaEntity;
import com.hoteltampur.reservas.repository.HabitacionRepository;
import com.hoteltampur.reservas.repository.ReservaRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@Component
public class DataSeeder implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(DataSeeder.class);

    private static final Map<String, String> MIGRACION_LEGACY = Map.of(
            "S1", "101", "S2", "102",
            "M1", "201", "M2", "202",
            "Q1", "204", "Q2", "205",
            "K1", "303", "K2", "304"
    );

    private final HabitacionRepository habitacionRepo;
    private final ReservaRepository reservaRepo;
    private final UsuarioAdminRepository usuarioAdminRepo;
    private final PasswordEncoder passwordEncoder;
    private final JdbcTemplate jdbc;
    private final String defaultAdminUsuario;
    private final String defaultAdminClave;

    public DataSeeder(HabitacionRepository habitacionRepo,
                      ReservaRepository reservaRepo,
                      UsuarioAdminRepository usuarioAdminRepo,
                      PasswordEncoder passwordEncoder,
                      JdbcTemplate jdbc,
                      @Value("${admin.usuario:admin}") String defaultAdminUsuario,
                      @Value("${admin.clave:}") String defaultAdminClave) {
        this.habitacionRepo = habitacionRepo;
        this.reservaRepo = reservaRepo;
        this.usuarioAdminRepo = usuarioAdminRepo;
        this.passwordEncoder = passwordEncoder;
        this.jdbc = jdbc;
        this.defaultAdminUsuario = defaultAdminUsuario;
        this.defaultAdminClave = defaultAdminClave;
    }

    @Override
    public void run(String... args) {
        asegurarEsquema();
        migrarIdsLegacy();
        inicializarCatalogo4Pisos();
        completarTokensQrExistentes();
        inicializarSuperAdmin();
    }

    private void inicializarSuperAdmin() {
        try {
            if (defaultAdminClave == null || defaultAdminClave.isBlank()) return;
            String usr = (defaultAdminUsuario == null || defaultAdminUsuario.isBlank()) ? "admin" : defaultAdminUsuario.trim().toLowerCase();
            if (!usuarioAdminRepo.existsByUsuarioIgnoreCase(usr)) {
                UsuarioAdminEntity admin = new UsuarioAdminEntity(
                        "USR-SUPERADMIN",
                        usr,
                        "Administrador Principal",
                        passwordEncoder.encode(defaultAdminClave),
                        "SUPERADMIN"
                );
                usuarioAdminRepo.save(admin);
                log.info("Usuario SUPERADMIN '{}' sembrado con hash BCrypt.", usr);
            }
        } catch (Exception e) {
            log.warn("No se pudo sembrar usuario SUPERADMIN: {}", e.getMessage());
        }
    }

    private void migrarIdsLegacy() {
        try {
            MIGRACION_LEGACY.forEach((viejo, nuevo) -> {
                jdbc.update("UPDATE reservas SET numero_habitacion = ? WHERE UPPER(numero_habitacion) = ?", nuevo, viejo);
                jdbc.update("UPDATE eventos_qr SET numero_habitacion = ? WHERE UPPER(numero_habitacion) = ?", nuevo, viejo);
                jdbc.update("UPDATE disponibilidad SET numero_habitacion = ? WHERE UPPER(numero_habitacion) = ?", nuevo, viejo);
            });
            List<HabitacionEntity> legacy = habitacionRepo.findAll().stream()
                    .filter(h -> MIGRACION_LEGACY.containsKey(h.getId().toUpperCase())
                            || "Doble".equalsIgnoreCase(h.getTipo())
                            || h.getId().toUpperCase().startsWith("D"))
                    .toList();
            if (!legacy.isEmpty()) {
                habitacionRepo.deleteAll(legacy);
                log.info("Habitaciones legacy migradas al plano real de 4 pisos: {}", legacy.size());
            }
        } catch (Exception e) {
            log.warn("Migración legacy omitida: {}", e.getMessage());
        }
    }

    private void inicializarCatalogo4Pisos() {
        Map<String, HabitacionEntity> existentes = habitacionRepo.findAll().stream()
                .collect(Collectors.toMap(HabitacionEntity::getId, Function.identity(), (a, b) -> a));

        List<HabitacionEntity> catalogoOficial = List.of(
                // Piso 1 · Ala Valle & Jardín (101–106)
                new HabitacionEntity("101", "Simple", 60.0, "Libre", 101, 1, "Norte", "Vista al Jardín", 18, 1, "Cama individual, baño privado con agua caliente 24h y Wi-Fi fibra"),
                new HabitacionEntity("102", "Simple", 60.0, "Libre", 102, 1, "Norte", "Vista al Patio Andino", 18, 1, "Cama individual, escritorio de trabajo y ropa de cama térmica"),
                new HabitacionEntity("103", "Simple", 60.0, "Libre", 103, 1, "Norte", "Vista Calle Magnolias", 18, 1, "Cama individual silenciosa, ideal para viajeros de paso"),
                new HabitacionEntity("104", "Simple", 60.0, "Libre", 104, 1, "Sur", "Acceso Directo Jardín", 19, 1, "Habitación accesible en primer nivel con baño amplio"),
                new HabitacionEntity("105", "Matrimonial", 80.0, "Libre", 105, 1, "Sur", "Vista al Jardín", 22, 2, "Cama matrimonial, TV por cable y calefacción de altura"),
                new HabitacionEntity("106", "Matrimonial", 80.0, "Libre", 106, 1, "Sur", "Vista al Valle", 22, 2, "Cama matrimonial con ventanal luminoso hacia el valle"),

                // Piso 2 · Ala Cordillera (201–206)
                new HabitacionEntity("201", "Matrimonial", 80.0, "Libre", 201, 2, "Norte", "Vista a la Montaña", 23, 2, "Cama matrimonial con aislamiento térmico y vista andina"),
                new HabitacionEntity("202", "Matrimonial", 80.0, "Libre", 202, 2, "Norte", "Vista a la Montaña", 23, 2, "Cama matrimonial acogedora con agua caliente permanente"),
                new HabitacionEntity("203", "Matrimonial", 80.0, "Libre", 203, 2, "Norte", "Balcón Francés", 24, 2, "Cama matrimonial con balcón francés hacia los cerros"),
                new HabitacionEntity("204", "Queen", 120.0, "Libre", 204, 2, "Sur", "Balcón con Vista", 28, 2, "Cama Queen Size, balcón privado y zona de estar"),
                new HabitacionEntity("205", "Queen", 120.0, "Libre", 205, 2, "Sur", "Balcón con Vista", 28, 2, "Cama Queen Size, Smart TV y vista despejada a la sierra"),
                new HabitacionEntity("206", "Queen", 120.0, "Libre", 206, 2, "Sur", "Vista al Río Rímac", 29, 2, "Cama Queen Size esquinera con sonido natural del valle"),

                // Piso 3 · Ala Mirador Andino (301–304)
                new HabitacionEntity("301", "Queen", 120.0, "Libre", 301, 3, "Norte", "Balcón Panorámico", 30, 2, "Cama Queen Size en altura con balcón panorámico"),
                new HabitacionEntity("302", "Queen", 120.0, "Libre", 302, 3, "Norte", "Balcón Panorámico", 30, 2, "Cama Queen Size luminosa con escritorio y TV cable"),
                new HabitacionEntity("303", "King", 140.0, "Libre", 303, 3, "Sur", "Mirador Cordillera", 36, 2, "Cama King Size, ducha de lluvia y Smart TV 50\""),
                new HabitacionEntity("304", "King", 140.0, "Libre", 304, 3, "Sur", "Mirador Cordillera", 36, 2, "Cama King Size con balcón privado y minibar"),

                // Piso 4 · Penthouse Cumbres de San Mateo (401–404)
                new HabitacionEntity("401", "King", 140.0, "Libre", 401, 4, "Norte", "Vista 180° Cordillera", 38, 2, "Suite King en piso superior con vista abierta a los Andes"),
                new HabitacionEntity("402", "King", 140.0, "Libre", 402, 4, "Norte", "Vista 180° Cordillera", 38, 2, "Suite King con ducha de lluvia, Smart TV y ambiente silencioso"),
                new HabitacionEntity("403", "King", 140.0, "Libre", 403, 4, "Sur", "Terraza Privada", 40, 2, "Suite King con terraza privada ideal para amaneceres andinos"),
                new HabitacionEntity("404", "King", 140.0, "Libre", 404, 4, "Sur", "Suite Esquinera 360°", 42, 2, "Suite principal esquinera con doble balcón panorámico")
        );

        for (HabitacionEntity oficial : catalogoOficial) {
            HabitacionEntity actual = existentes.get(oficial.getId());
            if (actual == null) {
                habitacionRepo.save(oficial);
            } else {
                // Preservar estado y tarifa actual si ya existe, pero completar metadatos de piso/vista
                if (actual.getPrecioNoche() <= 0) actual.setPrecioNoche(oficial.getPrecioNoche());
                if (actual.getEstado() == null || actual.getEstado().isBlank()) actual.setEstado("Libre");
                actual.setNumero(oficial.getNumero());
                actual.setPiso(oficial.getPiso());
                actual.setAla(oficial.getAla());
                actual.setVista(oficial.getVista());
                actual.setAreaM2(oficial.getAreaM2());
                actual.setCapacidad(oficial.getCapacidad());
                actual.setDescripcion(oficial.getDescripcion());
                habitacionRepo.save(actual);
            }
        }
        log.info("DataSeeder completado. Total habitaciones en 4 pisos: {}", habitacionRepo.count());
    }

    private void completarTokensQrExistentes() {
        try {
            List<ReservaEntity> sinQr = reservaRepo.findByQrTokenIsNull();
            if (!sinQr.isEmpty()) {
                for (ReservaEntity r : sinQr) {
                    r.setQrToken("TMPQR-" + UUID.randomUUID().toString().replace("-", "").toUpperCase());
                    if (r.getEstadoEstadia() == null || r.getEstadoEstadia().isBlank()) {
                        r.setEstadoEstadia("PENDIENTE");
                    }
                }
                reservaRepo.saveAll(sinQr);
                log.info("Tokens QR generados retroactivamente para {} reservas existentes.", sinQr.size());
            }
        } catch (Exception e) {
            log.warn("No se pudieron completar tokens QR retroactivos: {}", e.getMessage());
        }
    }

    private void asegurarEsquema() {
        String[][] columnasHabitaciones = {
                {"precio_noche", "DOUBLE PRECISION"},
                {"estado", "VARCHAR(20)"},
                {"numero", "INTEGER"},
                {"piso", "INTEGER"},
                {"ala", "VARCHAR(20) DEFAULT 'Norte'"},
                {"vista", "VARCHAR(80)"},
                {"area_m2", "INTEGER"},
                {"capacidad", "INTEGER DEFAULT 2"},
                {"descripcion", "VARCHAR(200)"}
        };
        for (String[] col : columnasHabitaciones) {
            ejecutarDdl("ALTER TABLE habitaciones ADD COLUMN IF NOT EXISTS " + col[0] + " " + col[1]);
        }

        String[][] columnasReservas = {
                {"numero_habitacion", "VARCHAR(10)"},
                {"metodo_pago", "VARCHAR(20)"},
                {"huespedes", "INTEGER DEFAULT 1"},
                {"tipo_documento", "VARCHAR(20) DEFAULT 'DNI'"},
                {"documento_verificado", "BOOLEAN DEFAULT FALSE"},
                {"idempotency_key", "VARCHAR(80)"},
                {"qr_token", "VARCHAR(80)"},
                {"estado_estadia", "VARCHAR(20) DEFAULT 'PENDIENTE'"},
                {"checkin_real_en", "TIMESTAMP"},
                {"checkout_real_en", "TIMESTAMP"},
                {"checkin_por", "VARCHAR(60)"},
                {"checkout_por", "VARCHAR(60)"},
                {"creado_en", "TIMESTAMP"}
        };
        for (String[] col : columnasReservas) {
            ejecutarDdl("ALTER TABLE reservas ADD COLUMN IF NOT EXISTS " + col[0] + " " + col[1]);
        }

        ejecutarDdl("""
            CREATE TABLE IF NOT EXISTS disponibilidad (
                id VARCHAR(50) PRIMARY KEY,
                numero_habitacion VARCHAR(10),
                fecha DATE,
                estado VARCHAR(20),
                codigo_reserva VARCHAR(30)
            )
        """);

        ejecutarDdl("""
            CREATE TABLE IF NOT EXISTS pagos (
                id VARCHAR(50) PRIMARY KEY,
                codigo_reserva VARCHAR(30),
                metodo VARCHAR(20),
                estado VARCHAR(30),
                voucher VARCHAR(50),
                monto DOUBLE PRECISION,
                creado_en TIMESTAMP DEFAULT NOW()
            )
        """);
        ejecutarDdl("ALTER TABLE pagos ADD COLUMN IF NOT EXISTS monto DOUBLE PRECISION");
        ejecutarDdl("ALTER TABLE pagos ADD COLUMN IF NOT EXISTS numero_operacion VARCHAR(50)");
        ejecutarDdl("ALTER TABLE pagos ADD COLUMN IF NOT EXISTS voucher_imagen TEXT");
        ejecutarDdl("ALTER TABLE pagos ADD COLUMN IF NOT EXISTS verificado_por VARCHAR(60)");
        ejecutarDdl("ALTER TABLE pagos ADD COLUMN IF NOT EXISTS verificado_en TIMESTAMP");

        ejecutarDdl("""
            CREATE TABLE IF NOT EXISTS eventos_qr (
                id VARCHAR(60) PRIMARY KEY,
                codigo_reserva VARCHAR(30) NOT NULL,
                qr_token VARCHAR(80) NOT NULL,
                tipo_evento VARCHAR(20) NOT NULL,
                huesped_nombre VARCHAR(140) NOT NULL,
                huesped_dni VARCHAR(30) NOT NULL,
                tipo_habitacion VARCHAR(30),
                numero_habitacion VARCHAR(10),
                huespedes INTEGER DEFAULT 1,
                operador VARCHAR(60),
                metodo_escaneo VARCHAR(30) DEFAULT 'QR_CAMARA',
                observacion VARCHAR(255),
                creado_en TIMESTAMP DEFAULT NOW()
            )
        """);

        ejecutarDdl("""
            CREATE TABLE IF NOT EXISTS limpieza_diaria (
                id VARCHAR(40) PRIMARY KEY,
                fecha DATE NOT NULL,
                habitacion_id VARCHAR(10) NOT NULL,
                numero INTEGER NOT NULL,
                limpiada BOOLEAN NOT NULL DEFAULT FALSE,
                estado_flujo VARCHAR(20) NOT NULL DEFAULT 'pendiente',
                hora_inicio VARCHAR(10),
                hora_fin VARCHAR(10),
                actualizado_en TIMESTAMP DEFAULT NOW()
            )
        """);

        ejecutarDdl("""
            CREATE TABLE IF NOT EXISTS usuarios_admin (
                id VARCHAR(40) PRIMARY KEY,
                usuario VARCHAR(60) NOT NULL UNIQUE,
                nombre VARCHAR(120) NOT NULL,
                password_hash VARCHAR(120) NOT NULL,
                rol VARCHAR(30) NOT NULL DEFAULT 'RECEPCION',
                activo BOOLEAN NOT NULL DEFAULT TRUE,
                ultimo_acceso TIMESTAMP,
                creado_en TIMESTAMP DEFAULT NOW()
            )
        """);

        ejecutarDdl("""
            CREATE TABLE IF NOT EXISTS audit_logs (
                id VARCHAR(40) PRIMARY KEY,
                usuario VARCHAR(60) NOT NULL,
                rol VARCHAR(30),
                accion VARCHAR(50) NOT NULL,
                recurso VARCHAR(120),
                detalle VARCHAR(255),
                ip VARCHAR(60),
                creado_en TIMESTAMP DEFAULT NOW()
            )
        """);

        ejecutarDdl("CREATE UNIQUE INDEX IF NOT EXISTS idx_reservas_qr_token ON reservas(qr_token) WHERE qr_token IS NOT NULL");
        ejecutarDdl("CREATE UNIQUE INDEX IF NOT EXISTS idx_reservas_idempotency ON reservas(idempotency_key) WHERE idempotency_key IS NOT NULL");
        ejecutarDdl("CREATE INDEX IF NOT EXISTS idx_eventos_qr_creado ON eventos_qr(creado_en DESC)");
        ejecutarDdl("CREATE INDEX IF NOT EXISTS idx_audit_logs_creado ON audit_logs(creado_en DESC)");
    }

    private void ejecutarDdl(String sql) {
        try {
            jdbc.execute(sql);
        } catch (Exception e) {
            log.warn("DDL omitido: {}", e.getMessage());
        }
    }
}
