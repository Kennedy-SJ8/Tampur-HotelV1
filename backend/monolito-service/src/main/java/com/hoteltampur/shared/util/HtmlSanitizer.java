package com.hoteltampur.shared.util;

/**
 * Utilidades puras compartidas (SRP).
 */
public final class HtmlSanitizer {

    private HtmlSanitizer() {}

    public static String escape(String input) {
        if (input == null) return "";
        return input.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&#39;");
    }
}
