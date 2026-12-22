package com.turtlemint.life.config;

import com.turtlemint.life.data.Insurer;

import java.io.IOException;
import java.io.Reader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Properties;

/** Run settings: -Dname=value wins over config/local.properties. */
public final class Settings {
    private static final Map<String, String> HOSTS = Map.of(
            "prod", "turtlemintinsurance",
            "sanity", "sanity.turtle-feature",
            "paradise", "paradise.turtle-feature");
    private static final Path FILE = Path.of("config/local.properties");

    private final Properties file = new Properties();

    public Settings() {
        if (Files.exists(FILE)) {
            try (Reader reader = Files.newBufferedReader(FILE)) {
                file.load(reader);
            } catch (IOException e) {
                throw new IllegalStateException("Cannot read " + FILE, e);
            }
        }
    }

    public String get(String name, String fallback) {
        String value = System.getProperty(name, file.getProperty(name, "")).trim();
        return value.isEmpty() ? fallback : value;
    }

    public String required(String name) {
        String value = get(name, "");
        if (value.isEmpty()) {
            throw new IllegalStateException("Set '" + name + "' in " + FILE + " (see local.properties.example) or with -D" + name + "=...");
        }
        return value;
    }

    /** Exactly one insurer per run, by code or name. */
    public Insurer insurer() {
        return Insurer.of(required("insurer"));
    }

    private String env() {
        String env = get("env", "prod");
        if (!HOSTS.containsKey(env)) {
            throw new IllegalStateException("Unknown env '" + env + "', use one of " + HOSTS.keySet());
        }
        return env;
    }

    public String loginUrl() {
        return env().equals("prod") ? "https://app.turtlemintpro.com/signup" : "https://app." + HOSTS.get(env()) + ".com/signup";
    }

    public String lifeHomeUrl() {
        return "https://pro." + HOSTS.get(env()) + ".com/life-insurance/life";
    }

    public boolean headless() {
        return Boolean.parseBoolean(get("headless", "false"));
    }

    public int number(String name, int fallback) {
        return Integer.parseInt(get(name, String.valueOf(fallback)));
    }
}
