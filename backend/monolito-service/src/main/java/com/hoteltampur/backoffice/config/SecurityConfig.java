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
 * Configuración oficial de Spring Security 6:
 * - Stateless JWT (HS256)
 * - RBAC con roles SUPERADMIN, RECEPCION, HOUSEKEEPING
 * - BCryptPasswordEncoder
 * - Cabeceras de seguridad HTTP y CORS controlado por entorno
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
                            res.getWriter().write("{\"error\":\"Acceso denegado. Su rol no tiene permisos para esta operación.\"}");
                        })
                )
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        // Salud y observabilidad
                        .requestMatchers(HttpMethod.GET, "/api/health", "/actuator/health", "/actuator/info").permitAll()
                        // Rutas públicas para huéspedes
                        .requestMatchers(HttpMethod.GET,
                                "/api/habitaciones",
                                "/api/disponibilidad",
                                "/api/calendario",
                                "/api/decolecta/**",
                                "/api/checkin-out/pase/**").permitAll()
                        .requestMatchers(HttpMethod.POST,
                                "/api/reservas",
                                "/api/pagos",
                                "/api/checkin-out/consultar-pase",
                                "/api/admin/login",
                                "/api/admin/refresh",
                                "/api/admin/logout").permitAll()
                        // Rutas exclusivas SUPERADMIN
                        .requestMatchers("/api/admin/usuarios", "/api/admin/usuarios/*/estado", "/api/admin/auditoria", "/api/admin/precios")
                        .hasRole("SUPERADMIN")
                        // Cambio de propia clave y perfil autenticado (cualquier rol admin)
                        .requestMatchers("/api/admin/me", "/api/admin/usuarios/mi-clave")
                        .hasAnyRole("SUPERADMIN", "RECEPCION", "HOUSEKEEPING")
                        // Limpieza (incluye rol HOUSEKEEPING)
                        .requestMatchers("/api/limpieza/**")
                        .hasAnyRole("SUPERADMIN", "RECEPCION", "HOUSEKEEPING")
                        // Resto del Backoffice y operación hotelera
                        .requestMatchers("/api/**")
                        .hasAnyRole("SUPERADMIN", "RECEPCION")
                        .anyRequest().permitAll()
                )
                .addFilterBefore(jwtFilter, UsernamePasswordAuthenticationFilter.class)
                .build();
    }
}
