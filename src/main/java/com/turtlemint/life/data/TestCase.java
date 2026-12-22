package com.turtlemint.life.data;

import com.turtlemint.life.core.Text;

import java.time.LocalDate;
import java.time.Period;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** One row of the TestCases sheet, read by column name. */
public final class TestCase {
    public static final int MAX_ADDONS = 3;

    /** An add-on to tick; option (e.g. "20 CI Package") and cover may be empty = keep the site's default. */
    public record Addon(String name, String option, String cover) {
        /** As written in the sheet. */
        @Override
        public String toString() {
            return name + (option.isEmpty() ? "" : " : " + option) + (cover.isEmpty() ? "" : " : " + cover);
        }
    }

    private final Map<String, String> values;

    public TestCase(Map<String, String> values) {
        this.values = new LinkedHashMap<>();
        values.forEach((column, value) -> this.values.put(Text.key(column),
                Text.squash(List.of("addons", "share", "functionality").contains(Text.key(column)) ? value.strip().replaceAll("\\s*\\R\\s*", " | ") : value)));
        // Each case's customer is named after it, so every lead shows which case made it: TC_07 -> "Test Seven".
        if (get("Name").isEmpty()) {
            this.values.put(Text.key("Name"), caseName(get("TC_No")));
        }
        if (get("Proposer_Name").isEmpty() && Text.same(get("ProposerIsInsured"), "No")) {
            this.values.put(Text.key("Proposer_Name"), caseName(get("TC_No")) + " Parent");
        }
    }

    private static final String[] ONES = {"Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
            "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"};
    private static final String[] TENS = {"", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"};

    /** "TC_07" -> "Test Seven", "TC_21" -> "Test Twenty One", "TC_105" -> "Test One Hundred Five": letters only, as name fields want. */
    static String caseName(String caseId) {
        String digits = caseId.replaceAll("[^0-9]", "");
        if (digits.isEmpty()) {
            return "Test Case";
        }
        int number = Integer.parseInt(digits.length() > 6 ? digits.substring(digits.length() - 6) : digits);
        return "Test " + words(number);
    }

    private static String words(int n) {
        if (n < 20) {
            return ONES[n];
        }
        if (n < 100) {
            return TENS[n / 10] + (n % 10 == 0 ? "" : " " + ONES[n % 10]);
        }
        if (n < 1000) {
            return ONES[n / 100] + " Hundred" + (n % 100 == 0 ? "" : " " + words(n % 100));
        }
        return words(n / 1000) + " Thousand" + (n % 1000 == 0 ? "" : " " + words(n % 1000));
    }

    public String get(String column) {
        return values.getOrDefault(Text.key(column), "");
    }

    public boolean has(String column) {
        return !get(column).isEmpty();
    }

    /** Compares without capitals and spaces. */
    public boolean is(String column, String value) {
        return Text.same(get(column), value);
    }

    public String required(String column) {
        if (!has(column)) {
            throw new IllegalArgumentException(id() + ": column '" + column + "' is empty in the sheet");
        }
        return get(column);
    }

    public String id() {
        return get("TC_No");
    }

    public LocalDate dateOfBirth() {
        return Text.date(required("DOB"));
    }

    /** Completed years today, which is what the site shows next to the date of birth. */
    public int age() {
        return ageOf("DOB");
    }

    public int ageOf(String dateColumn) {
        return Period.between(Text.date(required(dateColumn)), LocalDate.now()).getYears();
    }

    /** In rupees: the amount set on the quotes page, else the profile's. */
    public long finalSumAssured() {
        return Text.cover(has("Result_SumAssured") ? get("Result_SumAssured") : required("SumAssured"));
    }

    /** Term plans have no category question; the sheet may say "Term Insurance" or leave it empty. */
    public boolean isTerm() {
        return !has("Category") || is("Category", "Term Insurance");
    }

    public Insurer insurer() {
        return Insurer.of(required("Insurer"));
    }

    /**
     * The Addons cell; empty or "None" means no add-ons.
     * One add-on is "name : option : amount", option and amount only if there are any; several stand on lines of their own.
     */
    public List<Addon> addons() {
        if (is("Addons", "None") || is("Addon1", "None")) {
            return List.of();
        }
        List<Addon> addons = new ArrayList<>();
        for (String text : get("Addons").split("\\|")) {
            if (!text.isBlank()) {
                addons.add(addon(text.trim()));
            }
        }
        for (int i = 1; i <= MAX_ADDONS && !has("Addons"); i++) { // the sheet's earlier layout: three columns each
            if (has("Addon" + i)) {
                addons.add(new Addon(get("Addon" + i), get("Addon" + i + "_Option"), get("Addon" + i + "_Cover")));
            }
        }
        return addons;
    }

    /** "name", "name : option", "name : amount" or "name : option : amount" (the option may be left empty). */
    private Addon addon(String text) {
        String[] parts = text.split(":", -1);
        for (int i = 0; i < parts.length; i++) {
            parts[i] = parts[i].trim();
        }
        String last = parts.length > 1 ? parts[parts.length - 1] : "";
        boolean amount = last.matches("(?i)(₹|rs\\.?)? ?[0-9][0-9.,]* ?(k|l|lakhs?|lacs?|cr|crores?)?");
        if (parts[0].isEmpty() || parts.length > 3 || parts.length == 3 && !last.isEmpty() && !amount) {
            throw new IllegalArgumentException(id() + ": Addons '" + text + "' is not 'name : option : amount'");
        }
        return new Addon(parts[0], parts.length == 3 || parts.length == 2 && !amount ? parts[1] : "", amount ? last : "");
    }

    /** Extra functionality a case tests besides the normal journey (sheet column Functionality). */
    public enum Feature {
        SHARE_TOP_PLANS("ShareTopPlans", "Top Selling Plans card: Share opens WhatsApp with a link"),
        SHARE_RESULT("ShareResult", "quotes page card: Share opens the Share Plan page; each document: shown, WhatsApp, Copy Link, Download"),
        SHARE_BI("ShareBI", "Benefit Illustration popup: Share opens WhatsApp with a link to the BI"),
        SHARE_PDP("SharePDP", "View Details: Share Plan opens the Share Plan page; each document: shown, WhatsApp, Copy Link, Download"),
        PDP_DOWNLOAD("PDPDownload", "View Details: each Downloads entry (Brochure) and Download BI"),
        COMPARE("CompareFlow", "quotes page: Compare this plan with a second one; the comparison shows this quote; its Share, Download, Differences"),
        LEAD("LeadFlow", "Pro dashboard Leads: this order's lead shows the case's name, gender, age, premium; View Quotes reopens the quotes"),
        ACTIVITY_POINTS("ActivityPoints", "quotes page toggle: on = the plan shows its Activity Points, off = they are hidden");

        public final String sheetValue;
        public final String tested;

        Feature(String sheetValue, String tested) {
            this.sheetValue = sheetValue;
            this.tested = tested;
        }
    }

    /**
     * The Functionality column (an older sheet's Share column is read the same way): empty = only the normal journey;
     * ShareTopPlans, ShareResult, ShareBI, SharePDP, PDPDownload, CompareFlow (ShareCompare), LeadFlow, ActivityPoints, several separated by ";" ","
     * "|" or a new line, or "All" for every one. Capitals and spaces do not matter.
     */
    public java.util.Set<Feature> features() {
        java.util.Set<Feature> features = java.util.EnumSet.noneOf(Feature.class);
        String cell = has("Functionality") ? get("Functionality") : get("Share");
        for (String part : cell.split("[;,|]")) {
            String key = Text.key(part);
            if (key.isEmpty() || key.equals("no") || key.equals("none")) {
                continue;
            }
            if (key.equals("all") || key.equals("yes") || key.equals("y")) {
                features.addAll(java.util.EnumSet.allOf(Feature.class));
                continue;
            }
            Feature feature = switch (key.replaceFirst("(page|flow|check|checks)$", "")) {
                case "sharetopplans", "sharetopplan", "topplans", "sharetopsellingplans" -> Feature.SHARE_TOP_PLANS;
                case "shareresult", "shareresults", "sharequotes", "sharequote" -> Feature.SHARE_RESULT;
                case "sharebi", "sharebenefitillustration" -> Feature.SHARE_BI;
                case "sharepdp", "shareviewdetails", "sharedetails" -> Feature.SHARE_PDP;
                case "pdpdownload", "pdpdownloads", "downloadpdp", "pdpbrochure", "viewdetailsdownload", "viewdetailsdownloads" -> Feature.PDP_DOWNLOAD;
                case "compare", "compareplans", "comparison", "sharecompare" -> Feature.COMPARE;
                case "lead", "leads" -> Feature.LEAD;
                case "activitypoints", "activitypoint", "points" -> Feature.ACTIVITY_POINTS;
                default -> throw new IllegalArgumentException(id() + ": Functionality '" + part.strip() + "' is not one of "
                        + java.util.Arrays.stream(Feature.values()).map(f -> f.sheetValue).toList() + " or All");
            };
            features.add(feature);
        }
        return features;
    }

    @Override
    public String toString() {
        return String.join(" ", id(), get("Insurer"), get("PlanName"));
    }
}
