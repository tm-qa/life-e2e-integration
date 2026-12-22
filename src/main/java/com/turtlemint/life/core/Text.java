package com.turtlemint.life.core;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Locale;
import java.util.stream.Collectors;

/** Small text helpers shared by the pages and the BI checks. */
public final class Text {
    private Text() {
    }

    /** "₹  16,502" -> 16502; fails when there are no digits. */
    public static long digits(String text) {
        String digits = text.replaceAll("[^0-9]", "");
        if (digits.isEmpty()) {
            throw new IllegalArgumentException("No number in '" + text + "'");
        }
        return Long.parseLong(digits);
    }

    /**
     * Rupees from what people type or the site shows: "₹1.05 Crs", "50 Lakhs", "₹ 1.00 Cr", "₹ 5.00 L", "₹ 50.00 K", "10000000".
     */
    public static long rupees(String text) {
        String value = text.replaceAll("[,₹\\s\u00a0]", "").toLowerCase(Locale.ROOT).replaceFirst("^(rs\\.?|inr)", "");
        var parts = java.util.regex.Pattern.compile("([0-9.]+)\\s*(cr|l|k)?[a-z]*").matcher(value);
        if (!parts.matches()) {
            throw new IllegalArgumentException("Not an amount: '" + text + "'");
        }
        long unit = parts.group(2) == null ? 1 : switch (parts.group(2)) {
            case "cr" -> 10_000_000L;
            case "l" -> 100_000L;
            default -> 1_000L;
        };
        return new java.math.BigDecimal(parts.group(1)).multiply(java.math.BigDecimal.valueOf(unit)).longValue();
    }

    /**
     * A cover amount from the sheet (SumAssured, Result_SumAssured): a bare number up to 20 is in crores ("2" = ₹2 Crs),
     * a bare number below 1000 is in lakhs ("50" = ₹50 Lakhs); anything with a unit, or 1000 and above, as written.
     */
    public static long cover(String text) {
        return sheetAmount(text, true);
    }

    /** Any other amount from the sheet (InvestmentAmount, ExistingCover, add-on cover): a bare number below 1000 is in lakhs. */
    public static long amount(String text) {
        return sheetAmount(text, false);
    }

    private static long sheetAmount(String text, boolean cover) {
        String value = text.replaceAll("[,₹\\s\u00a0]", "");
        if (!value.matches("[0-9]+(\\.[0-9]+)?")) {
            return rupees(text);
        }
        java.math.BigDecimal number = new java.math.BigDecimal(value);
        if (number.signum() == 0 || number.compareTo(java.math.BigDecimal.valueOf(1000)) >= 0) {
            return number.longValue();
        }
        long unit = cover && number.compareTo(java.math.BigDecimal.valueOf(20)) <= 0 ? 10_000_000L : 100_000L;
        return number.multiply(java.math.BigDecimal.valueOf(unit)).longValue();
    }

    /** How far a shown amount can be from the real one: the site prints lakhs and crores with two decimals. */
    public static long rounding(String shown) {
        String unit = shown.replaceAll("[^A-Za-z]", "").toUpperCase(Locale.ROOT);
        return unit.startsWith("CR") ? 100_000 : unit.startsWith("L") ? 1_000 : unit.startsWith("K") ? 10 : 1;
    }

    public static String squash(String text) {
        return text.replace('\u00a0', ' ').replaceAll("\\s+", " ").trim();
    }

    /** Characters that make no difference between the sheet and the site: spaces, hyphens and the rupee sign. */
    private static final String IGNORED = " \u00a0\t\r\n-\u2013₹";
    private static final String UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

    /** " HALF  yearly" and "Half-Yearly" have the same key. */
    public static String key(String text) {
        StringBuilder key = new StringBuilder();
        for (char c : text.toCharArray()) {
            if (IGNORED.indexOf(c) < 0) {
                key.append(Character.toLowerCase(c));
            }
        }
        return key.toString();
    }

    /** Does the site's text mean the sheet's value? Ignores capitals and spaces; "10" is also "10 years" or "10 lakhs". */
    public static boolean same(String shown, String wanted) {
        return keys(wanted).contains(key(shown));
    }

    /** The same comparison as an XPath condition: [xpathSame(".", "half yearly")]. */
    public static String xpathSame(String node, String wanted) {
        String shown = "translate(" + node + ",'" + UPPER + IGNORED + "','" + UPPER.toLowerCase(Locale.ROOT) + "')";
        // One test however many spellings there are: is "|shown|" inside "|key1|key2|...|"?
        String all = keys(wanted).stream().filter(key -> !key.contains("|")).collect(Collectors.joining("|", "|", "|"));
        return "contains(" + xpath(all) + ",concat('|'," + shown + ",'|'))";
    }

    /** Spellings of one unit: the sheet may use any of them, the site shows one. */
    private static final List<List<String>> UNITS = List.of(
            List.of("year", "years", "yr", "yrs"),
            List.of("lakh", "lakhs", "lac", "lacs", "l"),
            List.of("cr", "crs", "crore", "crores"),
            List.of("%", "@%"));

    /**
     * What the site may show for a sheet value. A bare number may be years, lakhs, crores or a percentage
     * ("2" finds "₹2 Crs", "8" finds "@ 8%"); a number with a unit finds every spelling of that unit only.
     */
    private static List<String> keys(String wanted) {
        String key = key(wanted);
        var parts = java.util.regex.Pattern.compile("@?(\\d+(?:\\.\\d+)?)([a-z%]*)").matcher(key);
        if (!parts.matches()) {
            return otherSpellings(key);
        }
        // "1.5", "1.50" and "1.500" are one number: the site writes two decimals ("₹1.50 Crs") or none ("₹2 Crs").
        String raw = parts.group(1);
        String plain = raw.contains(".") ? raw.replaceAll("0+$", "").replaceAll("\\.$", "") : raw;
        List<String> numbers = plain.contains(".")
                ? List.of(raw, plain, new java.math.BigDecimal(plain).setScale(2, java.math.RoundingMode.UNNECESSARY).toPlainString())
                : List.of(raw, plain, plain + ".00");
        String unit = parts.group(2);
        List<String> keys = new java.util.ArrayList<>(List.of(key));
        for (String number : numbers.stream().distinct().toList()) {
            for (List<String> spellings : UNITS) {
                if (unit.isEmpty() || spellings.contains(unit)) {
                    spellings.forEach(s -> keys.add(s.startsWith("@") ? "@" + number + "%" : number + s));
                }
            }
            if (unit.isEmpty()) {
                keys.add(number);
            }
        }
        return keys.stream().distinct().toList();
    }

    /**
     * A longer value with amounts in it, such as an income band: "10 Lakh to 15 Lakh" also finds "10 Lac to 15 Lac"
     * and "10 lakhs to 15 lakhs" (the site spells lakh differently on different screens), the same for crores.
     */
    private static List<String> otherSpellings(String key) {
        List<String> keys = new java.util.ArrayList<>(List.of(key));
        for (List<String> spellings : UNITS.subList(1, 3)) {
            String any = "(?<=\\d)(" + spellings.stream().sorted((a, b) -> b.length() - a.length())
                    .filter(s -> s.length() > 1).collect(Collectors.joining("|")) + ")";
            if (java.util.regex.Pattern.compile(any).matcher(key).find()) {
                spellings.stream().filter(s -> s.length() > 1).forEach(s -> keys.add(key.replaceAll(any, s)));
            }
        }
        return keys.stream().distinct().toList();
    }

    /** Dates in the sheet: 15/06/1990, also 15/6/1990, 15-06-1990 or 15.06.1990 (always day first). */
    public static LocalDate date(String text) {
        try {
            return LocalDate.parse(text.replaceAll("\\s", "").replaceAll("[-.]", "/"), DateTimeFormatter.ofPattern("d/M/yyyy"));
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException("'" + text + "' is not a date like 15/06/1990");
        }
    }

    /** XPath string literal, safe for names that contain an apostrophe. */
    public static String xpath(String text) {
        return text.contains("\"") ? "'" + text + "'" : "\"" + text + "\"";
    }
}
