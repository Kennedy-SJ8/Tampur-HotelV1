package com.hoteltampur.backoffice.config;

import com.hoteltampur.backoffice.service.JwtTokenService;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.Arrays;
import java.util.List;

/**
 * Spring Security 6 con delegación estricta de responsabilidades por rol (RBAC):
 * - SUPERADMIN   : Control total (usuarios, auditoría, tarifas, eliminar reservas, reportes, operación)
 * - RECEPCION    : Operación huéspedes (QR Check-in/Out, confirmar/cancelar reservas, calendario, plano, limpieza)
 * - CAJA         : Finanzas y reportes (Dashboard ADR/RevPAR, Caja/Ingresos, lectura reservas, exportar CSV)
 * - HOUSEKEEPING : Limpieza diaria y estado de limpieza en plano de habitaciones
 */
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {

    @Value("${cors.allowed-origins:*}")
    private String allowedOriginsConfig;

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder(10);
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration config = new CorsConfiguration();
        List<String> origins = Arrays.stream((allowedOriginsConfig == null ? "*" : allowedOriginsConfig).split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .toList();

        if (origins.contains("*")) {
            config.setAllowedOriginPatterns(List.of("*"));
        } else {
            config.setAllowedOrigins(origins);
        }
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("Authorization", "Content-Type", "Accept"));
        config.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", config);
        return source;
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http,
                                                   JwtTokenService jwtTokenService,
                                                   CorsConfigurationSource corsConfigurationSource) throws Exception {
        JwtAuthenticationFilter jwtFilter = new JwtAuthenticationFilter(jwtTokenService);

        return http
                .cors(cors -> cors.configurationSource(corsConfigurationSource))
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .headers(headers -> headers
                        .frameOptions(frame -> frame.sameOrigin())
                        .contentTypeOptions(Customizer.withDefaults())
                        .referrerPolicy(ref -> ref.policy(
                                ReferrerPolicyHeaderWriter.ReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN))
                )
                .exceptionHandling(ex -> ex
                        .authenticationEntryPoint((req, res, authEx) -> {
                            res.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
                            res.setContentType("application/json; charset=UTF-8");
                            res.getWriter().write("{\"error\":\"No autorizado. Inicie sesión como administrador.\"}");
                        })
                        .accessDeniedHandler((req, res, deniedEx) -> {
                            res.setStatus(HttpServletResponse.SC_FORBIDDEN);
                            res.setContentType("application/json; charset=UTF-8");
                            res.getWriter().write("{\"error\":\"Acceso denegado. Su rol no tiene permiso para esta operación.\"}");
                        })
                )
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        // Salud y observabilidad
                        .requestMatchers(HttpMethod.GET, "/api/health", "/actuator/health", "/actuator/info").permitAll()
                        // Endpoints públicos de huéspedes
                        .requestMatchers(HttpMethod.GET,
                                "/api/habitaciones",
                                "/api/disponibilidad",
                                "/api/calendario",
                                "/api/decolecta/**",
                                "/api/checkin-out/pase/**").permitAll()
                        .requestMatchers(HttpMethod.POST,
                                "/api/reservas",
                                "/api/pagos",
                                "/api/pagos/webhook-billetera",
                                "/api/checkin-out/consultar-pase",
                                "/api/admin/login",
                                "/api/admin/refresh",
                                "/api/admin/logout",
                                "/api/admin/recuperar-clave/solicitar",
                                "/api/admin/recuperar-clave/confirmar").permitAll()

                        // Solo SUPERADMIN: usuarios, auditoría, tarifas, borrado definitivo de reservas
                        .requestMatchers("/api/admin/usuarios", "/api/admin/usuarios/*/estado", "/api/admin/usuarios/*/correo", "/api/admin/auditoria", "/api/admin/precios")
                        .hasRole("SUPERADMIN")
                        .requestMatchers(HttpMethod.DELETE, "/api/reservas/**")
                        .hasRole("SUPERADMIN")

                        // Perfil y cambio de clave/correo propio: cualquier rol autenticado
                        .requestMatchers("/api/admin/me", "/api/admin/usuarios/mi-clave", "/api/admin/usuarios/mi-correo")
                        .hasAnyRole("SUPERADMIN", "RECEPCION", "CAJA", "HOUSEKEEPING")

                        // Finanzas y reportes: SUPERADMIN y CAJA
                        .requestMatchers("/api/admin/dashboard", "/api/admin/export/**", "/api/reportes/**")
                        .hasAnyRole("SUPERADMIN", "CAJA")

                        // Lectura de reservas y pagos: SUPERADMIN, RECEPCION y CAJA
                        .requestMatchers(HttpMethod.GET, "/api/reservas/**", "/api/bitacora/**", "/api/pagos/**")
                        .hasAnyRole("SUPERADMIN", "RECEPCION", "CAJA")

                        // Operación de reservas, verificación de pagos, calendario y QR: SUPERADMIN y RECEPCION
                        .requestMatchers("/api/checkin-out/**", "/api/calendario/**", "/api/reservas/**", "/api/pagos/**")
                        .hasAnyRole("SUPERADMIN", "RECEPCION")

                        // Ocupación (plano) y Limpieza: SUPERADMIN, RECEPCION y HOUSEKEEPING
                        .requestMatchers("/api/limpieza/**", "/api/ocupacion/**")
                        .hasAnyRole("SUPERADMIN", "RECEPCION", "HOUSEKEEPING")

                        .requestMatchers("/api/**").hasRole("SUPERADMIN")
                        .anyRequest().permitAll()
                )
                .addFilterBefore(jwtFilter, UsernamePasswordAuthenticationFilter.class)
                .build();
    }
}
