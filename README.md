# Hotel Támpur — Plataforma de Reservas y Gestión Hotelera (Producción)

Sistema Full-Stack para **Hotel Támpur** (San Mateo, Huarochirí, Lima · 3,200 msnm) desplegado en **Vercel + Render + Supabase**.

## Stack Tecnológico

- **Backend (`backend/monolito-service`):** Java 21 · Spring Boot 3.5.6 · **Spring Security 6** (JWT HS256 Access/Refresh, BCrypt, RBAC `SUPERADMIN` / `RECEPCION` / `HOUSEKEEPING`) · Spring Data JPA · Jakarta Bean Validation · Caffeine Cache · Spring Actuator · PostgreSQL (Supabase).
- **Frontend & Edge API (`frontend/`):** ES2022 Modules (arquitectura SOLID sin dependencias pesadas) · **Node.js 20+** · Vercel Serverless Functions (`/api/decolecta`, `/api/health`) · `html5-qrcode` · `qrcode-generator` · `node:test`.
- **Base de datos:** Supabase PostgreSQL con **RLS activado** en todas las tablas públicas (`docs/schema.sql`).

## Funcionalidades Principales

1. **Verificación de Identidad Decolecta (RENIEC DNI / SUNAT RUC):** proxy seguro en Vercel (`/api/decolecta`) y respaldo en Spring Boot (`/api/decolecta/consultar`) con caché TTL y rate limit por IP.
2. **Check-in y Check-out con Código QR único por cliente:**
   - Pase Digital QR generado automáticamente por reserva, descargable en PNG, enviado por correo (Brevo) y recuperable en "Mi Pase QR".
   - Escáner con cámara, lector USB o manual en el Backoffice con actualización automática de estado de habitación (`Ocupada` → `Limpieza`), protección contra doble escaneo, conteo en vivo y bitácora exportable en CSV (`eventos_qr`).
3. **Plano Arquitectónico Interactivo de 4 Pisos (20 habitaciones: `101`–`404`):**
   - Distribución Ala Norte · Pasillo Central · Ala Sur para las 4 categorías (`Simple`, `Matrimonial`, `Queen`, `King`), disponible tanto en la web pública como en el Panel Admin.
4. **Panel Administrativo Empresarial:**
   - Dashboard Ejecutivo (**Ocupación %**, **ADR**, **RevPAR**, ocupación por piso, ingresos por categoría y método de pago, exportación CSV anti-inyección).
   - Gestión de operadores RBAC con BCrypt y Bitácora de Auditoría de Seguridad (`audit_logs`).

## Desarrollo Local (Node.js 20+)

```bash
cd frontend
npm test        # Pruebas automatizadas con node:test
npm run check   # Verificación de sintaxis ES Modules y Vercel Functions
npm run dev     # Servidor local en http://localhost:3000
```

## Despliegue en Producción

1. **Supabase:** ejecutar `docs/schema.sql` en el SQL Editor.
2. **Vercel (Root Directory: `frontend`):** configurar la variable de entorno `DECOLECTA_API_KEY`.
3. **Render (Docker `Dockerfile.monolito`):** configurar las variables descritas en `.env.example` (`SUPABASE_DB_URL`, `SUPABASE_DB_USER`, `SUPABASE_DB_PASSWORD`, `ADMIN_USUARIO`, `ADMIN_CLAVE`, `ADMIN_TOKEN_SECRET`, `DECOLECTA_API_KEY`, `BREVO_API_KEY`, `CORS_ALLOWED_ORIGINS`, `APP_PUBLIC_URL`).
