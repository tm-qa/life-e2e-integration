package com.turtlemint.life.bi;

import com.turtlemint.life.core.Text;
import com.turtlemint.life.data.Quote;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Checks the BI against what was entered and quoted. Name, age, payment frequency, policy term (PT), premium payment
 * term (PPT), sum assured, premium and each rider's name, amount and premium must be the same, everywhere the BI prints
 * them: another value FAILs, and so does a value that is not found. Each insurer words its BI differently: see
 * {@link BiLabels}. WARN is only used where insurers differ in wording (plan option) or print nothing (HDFC: gender).
 */
public final class BiVerifier {
    public enum Result { PASS, FAIL, WARN, INFO }

    public record Check(String field, String expected, String found, Result result, String where) {
        public Check(String field, String expected, String found, Result result) {
            this(field, expected, found, result, "BI");
        }

        /** Same: PASS. One rupee apart is rounding: WARN, so that it is mentioned. displayRounding: "₹ 1.00 L" hides less than ₹1,000. */
        static Check amount(String field, long expected, long found, long displayRounding, String where) {
            long difference = Math.abs(found - expected);
            Result result = difference == 0 || difference <= displayRounding && displayRounding > 1 ? Result.PASS
                    : difference == 1 ? Result.WARN : Result.FAIL;
            return new Check(field, String.valueOf(expected), found + (result == Result.WARN ? " (₹1 difference: rounding)" : ""), result, where);
        }

        @Override
        public String toString() {
            return result == Result.INFO ? result + "  " + field + ": " + found
                    : result + "  " + field + ": expected " + expected + ", " + where + " has " + found;
        }
    }

    /**
     * What the BI must show. frequency is the site's word (Yearly, Half-Yearly...).
     * proposerAge: 0 when the insured is the proposer; otherwise the BI prints both ages.
     * tobacco null: not asked for this kind of plan. sumAssured 0: not in the sheet, so only reported.
     * ridersOnTop: riders' premiums not included in premium (investment plans; insurers print it with or without them).
     */
    public record Expected(List<String> names, int age, int proposerAge, String gender, Boolean tobacco, String plan,
                           String option, long sumAssured, int policyTerm, int payTerm, String frequency,
                           long premium, long ridersOnTop, List<Quote.Rider> riders) {
    }

    private final String text;
    private final List<Check> checks = new ArrayList<>();

    public BiVerifier(String pdfText) {
        // "1,00,00,000" -> "10000000"; spaces are squeezed but line breaks are kept.
        this.text = pdfText.replace('\u00a0', ' ').replaceAll("(?<=\\d) ?,(?=\\d)", "").replaceAll("[ \\t]+", " ");
    }

    public static String textOf(Path pdf) {
        try (PDDocument document = PDDocument.load(pdf.toFile())) {
            PDFTextStripper stripper = new PDFTextStripper();
            stripper.setSortByPosition(true);
            return stripper.getText(document);
        } catch (IOException e) {
            throw new AssertionError("The downloaded BI is not a readable PDF: " + pdf.getFileName() + " (" + e.getMessage() + ")");
        }
    }

    public List<Check> verify(Expected e) {
        checks.clear();
        for (String name : e.names()) {
            name(name);
        }
        contains("Plan name", e.plan(), Result.FAIL);
        // The site adds words the insurer does not print: "Life Plus : With Accidental Death Benefit" is "Life Plus".
        contains("Plan option", e.option().split(":")[0].trim(), Result.WARN);
        labelled("Age", String.valueOf(e.age()), e.proposerAge() > 0 ? String.valueOf(e.proposerAge()) : "");
        labelled("Gender", e.gender().toLowerCase(Locale.ROOT), e.proposerAge() > 0 ? "any" : "");
        if (e.tobacco() != null) {
            labelled("Tobacco", e.tobacco() ? "yes" : "no", "");
        }
        labelled("Policy term", String.valueOf(e.policyTerm()), "");
        labelled("Premium payment term", String.valueOf(e.payTerm()), "");
        labelled("Payment frequency", frequency(e.frequency()), "");
        if (e.sumAssured() > 0) {
            // A rider's own document in the PDF prints the rider's sum assured under the same words.
            labelled("Sum assured", String.valueOf(e.sumAssured()),
                    e.riders().stream().map(rider -> String.valueOf(rider.cover())).toArray(String[]::new));
        } else {
            inform("Sum assured");
        }
        premium(e.premium(), e.ridersOnTop());
        inform("Premium from year 2");
        e.riders().forEach(this::rider);
        return List.copyOf(checks);
    }

    private void contains(String field, String expected, Result ifMissing) {
        boolean found = letters(text).contains(letters(expected));
        checks.add(new Check(field, expected, found ? expected : "no such text", found ? Result.PASS : ifMissing));
    }

    /** The whole name, not part of a longer one; capitals, line breaks and a title such as "Mr." do not matter. */
    private void name(String expected) {
        boolean found = Pattern.compile("(?<!\\p{L})" + words(expected, "\\s+") + "(?!\\p{L})", Pattern.CASE_INSENSITIVE).matcher(text).find();
        checks.add(new Check("Name", expected, found ? expected : "no such name", found ? Result.PASS : Result.FAIL));
    }

    /** Every place where the BI prints this field must have the expected value (or the other person's, if allowed). */
    private void labelled(String field, String expected, String... alsoAllowed) {
        List<String> others = List.of(alsoAllowed);
        Set<String> found = values(field);
        boolean ok = found.contains(expected)
                && found.stream().allMatch(v -> v.equals(expected) || others.contains(v) || others.contains("any"));
        checks.add(new Check(field, expected, found.isEmpty() ? "no known label (add it in BiLabels)" : String.join(" / ", found),
                ok ? Result.PASS : found.isEmpty() && field.equals("Gender") ? Result.WARN : Result.FAIL));
    }

    private Set<String> values(String field) {
        Set<String> found = new LinkedHashSet<>();
        for (Pattern label : BiLabels.of(field)) {
            Matcher matcher = label.matcher(text);
            while (matcher.find()) {
                found.add(normalize(field, matcher.group(1)));
            }
        }
        return found;
    }

    /** The first year's instalment, which is what the site quotes; it rounds, so one rupee more or less is the same. */
    private void premium(long expected, long ridersOnTop) {
        String found = values("Premium").stream().findFirst().orElse("");
        if (found.isEmpty()) {
            checks.add(new Check("Premium", String.valueOf(expected), "no known label (add it in BiLabels)", Result.FAIL));
        } else {
            boolean withRiders = ridersOnTop > 0 && near(found, expected + ridersOnTop, 1);
            checks.add(Check.amount("Premium", withRiders ? expected + ridersOnTop : expected, Long.parseLong(found), 0, "BI"));
        }
    }

    private void rider(Quote.Rider rider) {
        String name = words(rider.name(), "\\W*");
        String cover = "";
        String premium = "";
        for (BiLabels.RiderLabel label : BiLabels.RIDERS) {
            if (cover.isEmpty() && label.site().matcher(rider.name()).find()) {
                cover = first(label.cover().replace("{name}", name));
                premium = cover.isEmpty() ? "" : first(label.premium().replace("{cover}", Pattern.quote(cover)));
            }
        }
        String missing = "not found (if the BI has it, add its row to BiLabels.RIDERS)";
        checks.add(new Check("Rider name", rider.name(), cover.isEmpty() ? missing : rider.name(), cover.isEmpty() ? Result.FAIL : Result.PASS));
        if (rider.cover() > 0) {
            checks.add(new Check("Rider amount", String.valueOf(rider.cover()), cover.isEmpty() ? missing : cover,
                    near(cover, rider.cover(), rider.coverRounding()) ? Result.PASS : Result.FAIL));
        } else {
            checks.add(new Check("Rider amount", "", (cover.isEmpty() ? missing : cover) + " (the site shows no amount to compare)", Result.INFO));
        }
        checks.add(premium.matches("\\d+") ? Check.amount("Rider premium", rider.premium(), Long.parseLong(premium), 0, "BI")
                : new Check("Rider premium", String.valueOf(rider.premium()), missing, Result.FAIL));
    }

    private String first(String regex) {
        Matcher matcher = Pattern.compile(regex, Pattern.CASE_INSENSITIVE).matcher(text);
        return matcher.find() ? matcher.group(1) : "";
    }

    private static boolean near(String found, long expected, long tolerance) {
        return found.matches("\\d+") && Math.abs(Long.parseLong(found) - expected) <= tolerance;
    }

    /** Regex for these words in this order, whatever stands between them. */
    private static String words(String text, String between) {
        return Stream.of(text.trim().split("[^\\p{L}\\p{N}]+")).filter(w -> !w.isEmpty()).map(Pattern::quote).collect(Collectors.joining(between));
    }

    /** Only reported: the site does not show this value, so there is nothing to compare it with. */
    private void inform(String field) {
        for (Pattern label : BiLabels.of(field)) {
            Matcher matcher = label.matcher(text);
            if (matcher.find()) {
                checks.add(new Check(field, "", matcher.group(1), Result.INFO));
                return;
            }
        }
    }

    private static String normalize(String field, String value) {
        String v = Text.squash(value).toLowerCase(Locale.ROOT);
        return switch (field) {
            case "Tobacco" -> v.startsWith("non") ? "no" : v.equals("smoker") ? "yes" : v;
            case "Payment frequency" -> frequency(v);
            default -> v;
        };
    }

    private static String frequency(String value) {
        String v = letters(value);
        if (v.startsWith("half") || v.startsWith("semi")) {
            return "half-yearly";
        }
        if (v.startsWith("annual") || v.startsWith("yearly")) {
            return "yearly";
        }
        return v.startsWith("month") ? "monthly" : v.startsWith("quarter") ? "quarterly" : v.startsWith("single") ? "single" : v;
    }

    private static String letters(String value) {
        return value.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
    }
}
