package com.turtlemint.life.bi;

import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * How insurers label each field in their BI. This is the only place to change when a BI fails with "no known label":
 * add a pattern whose first (group) is the value. Case is ignored, and commas inside numbers are already removed.
 */
final class BiLabels {
    // Some PDFs print a number with gaps ("2  9     y  ears"): that copy is skipped, the same field is printed elsewhere too.
    private static final String YEARS = "(?: ?\\(years\\) ?[:\\-]| ?[:\\-])? ?(\\d{1,2})\\b(?! +\\d)";
    private static final String AMOUNT = "(?:rs\\.?|₹)?\\s*(\\d{4,})";

    private static final Map<String, List<Pattern>> LABELS = Map.of(
            "Age", patterns(
                    "\\bage \\(years\\)\\s*:\\s*(\\d{1,2})\\b",                 // Bajaj
                    "\\bage:\\s*(\\d{1,2})\\b",                              // HDFC
                    "age & gender\\s*:\\s*(\\d{1,2}) years",                      // Axis Max
                    "\\bage of the [^\\n]*\\((\\d{1,2}) years\\)"),               // ICICI
            "Gender", patterns(
                    "gender[^\\n]{0,40}?\\b(male|female)\\b"),
            "Tobacco", patterns(
                    "\\bsmoker\\s*:\\s*(yes|no)\\b",                             // Tata
                    "tobacco user\\s*:\\s*(yes|no)",                              // Bajaj
                    "risk class\\s*:\\s*(non-? ?smoker|smoker)",                  // Axis Max
                    "smoker / non-\\s*:\\s*(non-? ?smoker|smoker)"),              // ICICI
            "Policy term", patterns("policy term" + YEARS),
            "Premium payment term", patterns("premium payment term" + YEARS),
            "Payment frequency", patterns(
                    "mode of payment of premium\\s*[:\\-]\\s*([a-z][a-z \\-]*)",  // Bajaj, Axis Max
                    "mode of premium payment\\s*[:\\-]\\s*([a-z][a-z \\-]*)",
                    "frequency of premium payment\\s*[:\\-]\\s*([a-z][a-z \\-]*)"), // ICICI
            "Sum assured", patterns(
                    "sum assured on death[^\\n\\d]{0,60}?" + AMOUNT,
                    "policy option [^\\n]*sum assured rs\\. ?" + AMOUNT),
            "Premium", patterns(
                    "instal?lment premium with gst with applicable discount if\\s+any ₹ ?(\\d+)", // Tata: plan and riders together
                    "amount of install?ment premium(?! from)[^\\d]{0,40}?" + AMOUNT),
            "Premium from year 2", patterns(
                    "amount of install?ment premium from[^\\d]{0,40}?" + AMOUNT,  // ICICI: year 1 has a discount
                    "install?ment premium year 2 onwards\\s*\\(rs\\)[ \\-]*" + AMOUNT)); // Bajaj

    /**
     * Where a BI prints an opted rider: cover finds its row by {name} (the add-on's name on the site) and gives the
     * amount; premium finds its price, by {cover} when it is in a table without the name. site = add-ons it is for.
     */
    record RiderLabel(Pattern site, String cover, String premium) {
        private static RiderLabel of(String site, String cover, String premium) {
            return new RiderLabel(Pattern.compile(site, Pattern.CASE_INSENSITIVE), cover, premium);
        }
    }

    private static final String MAX_PREMIUMS = "installment premium without gst \\(in rs\\.\\) "; // base, joint life, accident, WOP, CI

    static final List<RiderLabel> RIDERS = List.of(
            // ICICI: rider's own information sheet + "Rider Details" table
            RiderLabel.of("health protect", "name of insurance[^\\n]*{name}[\\s\\S]{0,900}?sum assured \\(in ₹\\): ?(\\d+)",
                    "rs\\. ?{cover}/- rs\\. ?(\\d+)/- \\d+%"),
            RiderLabel.of("accidental death benefit", "{name} rs\\. ?(\\d+)", "accidental death cover \\(b\\) ₹ ?(\\d+)"),
            // Bajaj: by UIN, because riders can have the same amount and the long name is cut by the UIN
            RiderLabel.of("accidental death benefit", "accidental death benefit ii 116b063v\\d\\d ₹ ?(\\d+)",
                    "116b063v\\d\\d[^₹]{0,60}?\\b{cover} \\d+ \\d+ na na (\\d+)"),
            RiderLabel.of("accidental permanent total", "accidental permanent 116b064v\\d\\d ₹ ?(\\d+)",
                    "116b064v\\d\\d[^₹]{0,60}?\\b{cover} \\d+ \\d+ na na (\\d+)"),
            // Bajaj: "Riders Opted" (name, UIN, amount) + "Rider Details" table
            RiderLabel.of(".", "{name}(?: ii)?\\s+(?:\\d+ )?\\d{3}b\\d{3}v\\d{2} ₹ ?(\\d+)", "\\b{cover} \\d+ \\d+ na na (\\d+)"),
            // Axis Max: "Accident Cover Yes 50000 29 Years" + columns of the premium table
            RiderLabel.of("accident cover", "{name} yes (\\d+) \\d+ years", MAX_PREMIUMS + "\\d+ \\d+ (\\d+)"),
            RiderLabel.of("wop plus", "\\(wop\\) plus rider yes (\\S+)", MAX_PREMIUMS + "\\d+ \\d+ \\d+ (\\d+)"),
            RiderLabel.of("critical illness and disability", "critical illness and disability rider yes (\\S+)",
                    MAX_PREMIUMS + "\\d+ \\d+ \\d+ \\d+ (\\d+)"),
            // Tata: the Health Buddy part; its rider table (term, term, return of premium, mode, amount) + premium summary
            RiderLabel.of("health buddy.*accidental total", "accidental total and permanent disability \\d+ \\d+ (?:yes|no) \\w+ (\\d+)",
                    "particulars accidental total and permanent disability[^\\n]*\\n[^\\n]*\\(rs\\.\\) (\\d+)"),
            // HDFC: "Rider Details" (name, UIN, PPT, PT, amount) + third column of the premium table
            RiderLabel.of("income benefit", "{name} rider \\w+ \\d+ years \\d+ years (\\d+)", "\\bpremium \\d+ \\d+ (\\d+)(?: \\d+){6,}"));

    private BiLabels() {
    }

    static List<Pattern> of(String field) {
        return LABELS.get(field);
    }

    private static List<Pattern> patterns(String... regexes) {
        return Stream.of(regexes).map(r -> Pattern.compile(r, Pattern.CASE_INSENSITIVE)).toList();
    }
}
