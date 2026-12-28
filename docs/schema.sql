-- ============================================
-- Hotel Támpur - Schema Producción para Supabase (PostgreSQL)
-- 4 Pisos · 20 Habitaciones Reales (101–404) + Decolecta + Check-in/Out QR
-- Idempotente: puede ejecutarse varias veces sin borrar reservas
-- ============================================

-- 1. Tabla de habitaciones (con metadatos arquitectónicos por piso)
create table if not exists habitaciones (
  id           text primary key,          -- 101..106, 201..206, 301..304, 401..404
  tipo         text not null,             -- Simple, Matrimonial, Queen, King
  precio_noche double precision not null,
  estado       text not null default 'Libre',
  numero       int,
  piso         int,
  ala          text default 'Norte',      -- Norte, Sur
  vista        text,
  area_m2      int,
  capacidad    int default 2,
  descripcion  text
);

alter table habitaciones add column if not exists numero      int;
alter table habitaciones add column if not exists piso        int;
alter table habitaciones add column if not exists ala         text default 'Norte';
alter table habitaciones add column if not exists vista       text;
alter table habitaciones add column if not exists area_m2     int;
alter table habitaciones add column if not exists capacidad   int default 2;
alter table habitaciones add column if not exists descripcion text;

-- 2. Tabla de reservas (con Decolecta + Check-in/Check-out QR + Idempotencia)
create table if not exists reservas (
  codigo               text primary key,       -- TMP-XXXXXX
  tipo_habitacion      text not null,
  nombre               text not null,
  dni                  text not null,
  tipo_documento       text default 'DNI',     -- DNI, RUC, PASAPORTE
  documento_verificado boolean default false,
  correo               text,
  telefono             text,
  fecha_entrada        date not null,
  fecha_salida         date not null,
  noches               int  not null,
  total                double precision not null,
  estado               text not null default 'Pendiente', -- Pendiente, Confirmada, Cancelada
  numero_habitacion    text,
  metodo_pago          text,
  huespedes            int default 1,
  idempotency_key      text unique,
  qr_token             text unique,
  estado_estadia       text not null default 'PENDIENTE', -- PENDIENTE, CHECKED_IN, CHECKED_OUT
  checkin_real_en      timestamptz,
  checkout_real_en     timestamptz,
  checkin_por          text,
  checkout_por         text,
  alerta_checkout_enviada_en timestamptz,
  creado_en            timestamptz default now()
);

alter table reservas add column if not exists numero_habitacion    text;
alter table reservas add column if not exists metodo_pago          text;
alter table reservas add column if not exists huespedes            int default 1;
alter table reservas add column if not exists tipo_documento       text default 'DNI';
alter table reservas add column if not exists documento_verificado boolean default false;
alter table reservas add column if not exists idempotency_key      text;
alter table reservas add column if not exists qr_token             text;
alter table reservas add column if not exists estado_estadia       text default 'PENDIENTE';
alter table reservas add column if not exists checkin_real_en      timestamptz;
alter table reservas add column if not exists checkout_real_en     timestamptz;
alter table reservas add column if not exists checkin_por          text;
alter table reservas add column if not exists checkout_por         text;
alter table reservas add column if not exists alerta_checkout_enviada_en timestamptz;
alter table reservas add column if not exists creado_en            timestamptz default now();

-- 3. Tabla de disponibilidad (calendario y bloqueos manuales)
create table if not exists disponibilidad (
  id                text primary key,
  numero_habitacion text not null,
  fecha             date not null,
  estado            text not null,
  codigo_reserva    text,
  unique (numero_habitacion, fecha)
);

-- 4. Tabla de pagos (con comprobante visual Yape/Plin y verificación en recepción)
create table if not exists pagos (
  id                text primary key,
  codigo_reserva    text,
  metodo            text,
  estado            text,
  voucher           text,
  monto             double precision,
  numero_operacion  text,
  voucher_imagen    text,
  verificado_por    text,
  verificado_en     timestamptz,
  creado_en         timestamptz default now()
);
alter table pagos add column if not exists monto            double precision;
alter table pagos add column if not exists numero_operacion text;
alter table pagos add column if not exists voucher_imagen   text;
alter table pagos add column if not exists verificado_por   text;
alter table pagos add column if not exists verificado_en    timestamptz;

-- 5. Tabla de auditoría y conteo de eventos QR (Check-in / Check-out en producción)
create table if not exists eventos_qr (
  id                text primary key,
  codigo_reserva    text not null,
  qr_token          text not null,
  tipo_evento       text not null,
  huesped_nombre    text not null,
  huesped_dni       text not null,
  tipo_habitacion   text,
  numero_habitacion text,
  huespedes         int default 1,
  operador          text,
  metodo_escaneo    text default 'QR_CAMARA',
  observacion       text,
  creado_en         timestamptz default now()
);

-- 6. Tabla persistente de limpieza diaria
create table if not exists limpieza_diaria (
  id             text primary key,
  fecha          date not null,
  habitacion_id  text not null,
  numero         int not null,
  limpiada       boolean not null default false,
  estado_flujo   text not null default 'pendiente',
  hora_inicio    text,
  hora_fin       text,
  actualizado_en timestamptz default now()
);

-- 7. Tabla de operadores RBAC del panel admin (con recuperación de contraseña por correo)
create table if not exists usuarios_admin (
  id              text primary key,
  usuario         text not null unique,
  nombre          text not null,
  correo          text,
  password_hash   text not null,
  rol             text not null default 'RECEPCION',
  activo          boolean not null default true,
  reset_code_hash text,
  reset_expira_en timestamptz,
  ultimo_acceso   timestamptz,
  creado_en       timestamptz default now()
);
alter table usuarios_admin add column if not exists correo          text;
alter table usuarios_admin add column if not exists reset_code_hash text;
alter table usuarios_admin add column if not exists reset_expira_en timestamptz;

-- Índices de producción
create unique index if not exists idx_reservas_qr_token on reservas(qr_token) where qr_token is not null;
create unique index if not exists idx_reservas_idempotency on reservas(idempotency_key) where idempotency_key is not null;
create index if not exists idx_reservas_fechas on reservas(fecha_entrada, fecha_salida);
create index if not exists idx_reservas_estado_estadia on reservas(estado_estadia);
create index if not exists idx_reservas_dni on reservas(dni);
create index if not exists idx_eventos_qr_creado on eventos_qr(creado_en desc);
create index if not exists idx_eventos_qr_codigo on eventos_qr(codigo_reserva);
create index if not exists idx_disponibilidad_fecha on disponibilidad(fecha);

-- Seguridad Supabase: activar RLS en todas las tablas públicas
alter table habitaciones     enable row level security;
alter table reservas         enable row level security;
alter table disponibilidad   enable row level security;
alter table pagos            enable row level security;
alter table eventos_qr       enable row level security;
alter table limpieza_diaria  enable row level security;

-- Catálogo oficial: 4 pisos · 20 habitaciones reales (Simple, Matrimonial, Queen, King)
insert into habitaciones (id, tipo, precio_noche, estado, numero, piso, ala, vista, area_m2, capacidad, descripcion) values
  -- Piso 1 · Ala Valle & Jardín
  ('101', 'Simple',      60,  'Libre', 101, 1, 'Norte', 'Vista al Jardín',          18, 1, 'Cama individual, baño privado con agua caliente 24h y Wi-Fi fibra'),
  ('102', 'Simple',      60,  'Libre', 102, 1, 'Norte', 'Vista al Patio Andino',    18, 1, 'Cama individual, escritorio de trabajo y ropa de cama térmica'),
  ('103', 'Simple',      60,  'Libre', 103, 1, 'Norte', 'Vista Calle Magnolias',    18, 1, 'Cama individual silenciosa, ideal para viajeros de paso'),
  ('104', 'Simple',      60,  'Libre', 104, 1, 'Sur',   'Acceso Directo Jardín',    19, 1, 'Habitación accesible en primer nivel con baño amplio'),
  ('105', 'Matrimonial', 80,  'Libre', 105, 1, 'Sur',   'Vista al Jardín',          22, 2, 'Cama matrimonial, TV por cable y calefacción de altura'),
  ('106', 'Matrimonial', 80,  'Libre', 106, 1, 'Sur',   'Vista al Valle',           22, 2, 'Cama matrimonial con ventanal luminoso hacia el valle'),
  -- Piso 2 · Ala Cordillera
  ('201', 'Matrimonial', 80,  'Libre', 201, 2, 'Norte', 'Vista a la Montaña',       23, 2, 'Cama matrimonial con aislamiento térmico y vista andina'),
  ('202', 'Matrimonial', 80,  'Libre', 202, 2, 'Norte', 'Vista a la Montaña',       23, 2, 'Cama matrimonial acogedora con agua caliente permanente'),
  ('203', 'Matrimonial', 80,  'Libre', 203, 2, 'Norte', 'Balcón Francés',           24, 2, 'Cama matrimonial con balcón francés hacia los cerros'),
  ('204', 'Queen',       120, 'Libre', 204, 2, 'Sur',   'Balcón con Vista',         28, 2, 'Cama Queen Size, balcón privado y zona de estar'),
  ('205', 'Queen',       120, 'Libre', 205, 2, 'Sur',   'Balcón con Vista',         28, 2, 'Cama Queen Size, Smart TV y vista despejada a la sierra'),
  ('206', 'Queen',       120, 'Libre', 206, 2, 'Sur',   'Vista al Río Rímac',       29, 2, 'Cama Queen Size esquinera con sonido natural del valle'),
  -- Piso 3 · Ala Mirador Andino
  ('301', 'Queen',       120, 'Libre', 301, 3, 'Norte', 'Balcón Panorámico',        30, 2, 'Cama Queen Size en altura con balcón panorámico'),
  ('302', 'Queen',       120, 'Libre', 302, 3, 'Norte', 'Balcón Panorámico',        30, 2, 'Cama Queen Size luminosa con escritorio y TV cable'),
  ('303', 'King',        140, 'Libre', 303, 3, 'Sur',   'Mirador Cordillera',       36, 2, 'Cama King Size, ducha de lluvia y Smart TV 50"'),
  ('304', 'King',        140, 'Libre', 304, 3, 'Sur',   'Mirador Cordillera',       36, 2, 'Cama King Size con balcón privado y minibar'),
  -- Piso 4 · Penthouse Cumbres de San Mateo
  ('401', 'King',        140, 'Libre', 401, 4, 'Norte', 'Vista 180° Cordillera',    38, 2, 'Suite King en piso superior con vista abierta a los Andes'),
  ('402', 'King',        140, 'Libre', 402, 4, 'Norte', 'Vista 180° Cordillera',    38, 2, 'Suite King con ducha de lluvia, Smart TV y ambiente silencioso'),
  ('403', 'King',        140, 'Libre', 403, 4, 'Sur',   'Terraza Privada',          40, 2, 'Suite King con terraza privada ideal para amaneceres andinos'),
  ('404', 'King',        140, 'Libre', 404, 4, 'Sur',   'Suite Esquinera 360°',     42, 2, 'Suite principal esquinera con doble balcón panorámico')
on conflict (id) do update set
  numero = excluded.numero,
  piso = excluded.piso,
  ala = excluded.ala,
  vista = excluded.vista,
  area_m2 = excluded.area_m2,
  capacidad = excluded.capacidad,
  descripcion = excluded.descripcion;


-- 7. Tabla de usuarios administrativos (Spring Security + BCrypt + RBAC)
create table if not exists usuarios_admin (
  id             text primary key,
  usuario        text not null unique,
  nombre         text not null,
  password_hash  text not null,
  rol            text not null default 'RECEPCION', -- SUPERADMIN, RECEPCION, HOUSEKEEPING
  activo         boolean not null default true,
  ultimo_acceso  timestamptz,
  creado_en      timestamptz default now()
);

-- 8. Tabla de auditoría de seguridad y acciones administrativas
create table if not exists audit_logs (
  id         text primary key,
  usuario    text not null,
  rol        text,
  accion     text not null,       -- LOGIN_OK, LOGIN_FAIL, CREAR_USUARIO, CAMBIO_TARIFAS, QR_CHECK_IN, etc.
  recurso    text,
  detalle    text,
  ip         text,
  creado_en  timestamptz default now()
);

create index if not exists idx_audit_logs_creado on audit_logs(creado_en desc);
create index if not exists idx_audit_logs_usuario on audit_logs(usuario);

alter table usuarios_admin enable row level security;
alter table audit_logs     enable row level security;
