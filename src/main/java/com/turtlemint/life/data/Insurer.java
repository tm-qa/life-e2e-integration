package com.turtlemint.life.data;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/** Insurers on the quotes page. The sheet and the insurer setting accept the site's code or any of the names. */
public enum Insurer {
    BAJAJLI("Bajaj Life", "Bajaj Allianz Life", "Bajaj"),
    ICICIPRULI("ICICI Prudential Life", "ICICI Prudential", "ICICI Life", "ICICI"),
    MAXLIFELI("Axis Max Life", "Max Life", "Axis Max"),
    HDFCLI("HDFC Life", "HDFC"),
    TATAAIALI("Tata AIA Life", "Tata AIA", "Tata");

    private final List<String> names;

    Insurer(String... names) {
        this.names = List.of(names);
    }

    public static Insurer of(String text) {
        String wanted = key(text);
        return Arrays.stream(values())
                .filter(i -> key(i.name()).equals(wanted) || i.names.stream().anyMatch(n -> key(n).equals(wanted)))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("Unknown insurer '" + text + "'. Use one of: "
                        + Arrays.stream(values()).map(i -> i.name() + " (" + i.names.get(0) + ")").toList()));
    }

    private static String key(String text) {
        return text.toLowerCase(Locale.ROOT).replaceAll("[^a-z]", "").replaceAll("(insurance|limited|ltd)", "");
    }
}
