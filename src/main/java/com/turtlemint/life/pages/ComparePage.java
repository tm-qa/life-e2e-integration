package com.turtlemint.life.pages;

import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.turtlemint.life.bi.BiVerifier.Check;
import com.turtlemint.life.bi.BiVerifier.Result;
import com.turtlemint.life.core.Text;
import com.turtlemint.life.core.Waits;
import com.turtlemint.life.data.Quote;

import java.util.ArrayList;
import java.util.List;

/**
 * Quotes page Compare: the case's plan and a second one are ticked, Compare Plans opens "Life Plans Comparison"
 * (/compare-plans/ORDER), where the case's plan must show the quote's premium, terms, cover and riders.
 */
public final class ComparePage {
    private static final String WHERE = "Compare page";

    private final Page page;

    public ComparePage(Page page) {
        this.page = page;
    }

    /** Ticks Compare on both cards and opens the comparison. Returns the bar's text (the plans chosen). */
    public String compare(PlanCard mine, PlanCard other) {
        mine.compareBox().check();
        other.compareBox().check();
        Locator button = page.locator("button:visible").filter(new Locator.FilterOptions().setHasText("Compare Plans")).last();
        button.waitFor();
        page.waitForCondition(button::isEnabled);
        String chosen = Text.squash(button.locator("xpath=ancestor::div[.//img][1]").innerText());
        button.click();
        page.waitForURL("**/compare-plans/**");
        page.getByText("Life Plans Comparison").first().waitFor();
        page.locator("[class*='PlanInfo-module__premiumDetails']").first().waitFor();
        Waits.wholePageLoaded(page);
        return chosen;
    }

    /** The case's plan on the comparison: premium, Policy Term, Premium Payment Term, Life Cover and riders. */
    public List<Check> verify(Quote quote, long sumAssured) {
        List<Check> checks = new ArrayList<>();
        String text = Text.squash(page.locator("body").innerText());
        int plans = page.locator("[class*='PlanInfo-module__premiumDetails']").count();
        checks.add(new Check("Plans compared", "2", String.valueOf(plans), plans >= 2 ? Result.PASS : Result.FAIL, WHERE));
        List<Long> premiums = page.locator("[class*='PlanInfo-module__premiumDetails'] span:first-child").allInnerTexts()
                .stream().map(Text::digits).toList();
        checks.add(new Check("Premium of " + quote.plan() + " - " + quote.option(), String.valueOf(quote.premium()), premiums.toString(),
                premiums.contains(quote.premium()) ? Result.PASS : Result.FAIL, WHERE));
        checks.add(row(text, "Premium Payment Term", quote.payTerm() + " years"));
        if (quote.policyTerm() > 0) {
            checks.add(row(text, "Policy Term", quote.policyTerm() + " years"));
        }
        if (sumAssured > 0) {
            String cover = sumAssured % 10_000_000 == 0 ? "₹ " + String.format("%.2f", sumAssured / 1e7) + "Cr" : null;
            if (cover != null) {
                checks.add(row(text, "Life Cover/Death Benefit", cover));
            }
        }
        for (Quote.Rider rider : quote.riders()) {
            int at = text.indexOf("Selected Rider");
            String riders = at < 0 ? "" : text.substring(at, Math.min(text.length(), at + 300));
            checks.add(new Check("Selected Rider", rider.name(), at < 0 ? "no 'Selected Rider' row" : riders.replaceAll("^(.{0,160}).*", "$1"),
                    Text.key(riders).contains(Text.key(rider.name())) ? Result.PASS : Result.FAIL, WHERE));
        }
        return checks;
    }

    /** The row's label is followed by its description and then one value per plan: the value must be among them. */
    private static Check row(String text, String label, String expected) {
        int at = text.indexOf(label);
        String after = at < 0 ? "" : text.substring(at, Math.min(text.length(), at + 220));
        boolean found = Text.key(after).contains(Text.key(expected));
        return new Check(label, expected, at < 0 ? "no '" + label + "' row" : after.replaceAll("^(.{0,140}).*", "$1"),
                found ? Result.PASS : Result.FAIL, WHERE);
    }

    public Locator shareButton() {
        return page.locator("[class*='DownloadAndShareCta-module__container'] button").filter(new Locator.FilterOptions().setHasText("Share")).first();
    }

    public Locator downloadButton() {
        return page.locator("[class*='DownloadAndShareCta-module__container'] button").filter(new Locator.FilterOptions().setHasText("Download")).first();
    }

    /** "Customize Compare" switch: on, each feature row can be ticked to choose what is compared and shared. */
    private Locator customizeSwitch() {
        return page.locator("[class*='CustomizeCompare-module__header'] button[role=switch]").first();
    }

    public boolean isCustomizing() {
        return "true".equals(customizeSwitch().getAttribute("aria-checked"));
    }

    /**
     * Switches "Customize Compare" on or off and waits until the page follows. Returns what changed: the switch and the number
     * of tick boxes, which the site adds next to the features when it is on.
     */
    public Check customize(boolean on) {
        Locator boxes = page.locator("main input[type=checkbox], main .ant-checkbox");
        int before = boxes.count();
        if (isCustomizing() != on) {
            customizeSwitch().click();
        }
        String state = on ? "on" : "off";
        try {
            page.waitForCondition(() -> isCustomizing() == on, new Page.WaitForConditionOptions().setTimeout(10_000));
        } catch (com.microsoft.playwright.TimeoutError e) {
            return new Check("Customize Compare " + state, "switch " + state, "switch stays " + (on ? "off" : "on"), Result.FAIL, WHERE);
        }
        Waits.wholePageLoaded(page);
        if (on) {
            Waits.appears(boxes.nth(before), 5_000);
        }
        int after = boxes.count();
        String shown = "switch " + state + ", tick boxes " + before + " -> " + after;
        boolean followed = on ? after > before : after <= before;
        return new Check("Customize Compare " + state, on ? "features can be ticked" : "tick boxes gone", shown,
                followed ? Result.PASS : Result.WARN, WHERE);
    }

    /** Tick boxes of the feature rows (shown while Customize Compare is on). */
    private Locator featureBoxes() {
        return page.locator("main .ant-checkbox-wrapper");
    }

    /** "Premium Payment Term": the first line of the row a tick box belongs to. */
    private static String featureName(Locator box) {
        return Text.squash(String.valueOf(box.evaluate(
                "e => { let row = e; for (let i = 0; i < 4; i++) { row = row.parentElement; } return row.innerText.split('\\n')[0]; }")));
    }

    /** Every feature that can be ticked, in page order. */
    public List<String> features() {
        return featureBoxes().all().stream().map(ComparePage::featureName).toList();
    }

    /** Ticks a few features (not all), spread over the list: the 1st, 3rd, 5th... Returns their names. */
    public List<String> tickSome(int how) {
        List<String> ticked = new ArrayList<>();
        int count = featureBoxes().count();
        for (int i = 0; i < count && ticked.size() < how; i += 2) {
            Locator box = featureBoxes().nth(i);
            ticked.add(featureName(box));
            box.click();
        }
        page.waitForCondition(() -> page.locator("main input[type=checkbox]:checked").count() == ticked.size(),
                new Page.WaitForConditionOptions().setTimeout(10_000));
        return ticked;
    }

    /** "Preview 3 Features": the page then shows only the ticked rows. */
    public Check preview(List<String> ticked) {
        Locator button = page.getByText(java.util.regex.Pattern.compile("^Preview \\d+ Features?$")).first();
        String label = Text.squash(button.innerText());
        button.click();
        try {
            page.waitForCondition(() -> featureBoxes().count() == ticked.size(), new Page.WaitForConditionOptions().setTimeout(10_000));
        } catch (com.microsoft.playwright.TimeoutError e) {
            // reported below with what is shown
        }
        Waits.wholePageLoaded(page);
        List<String> shown = features();
        boolean same = new java.util.HashSet<>(shown).equals(new java.util.HashSet<>(ticked));
        return new Check("Preview features", "only " + ticked, "'" + label + "' shows " + shown, same ? Result.PASS : Result.FAIL, WHERE);
    }

    /** "Recommend" under a plan: it becomes "Recommended" with a tick, and its column is highlighted. */
    public Check recommend(int plan) {
        Locator sections = page.locator("[class*='PlanInfo-module__recommendedSection']");
        if (sections.count() <= plan) {
            return new Check("Recommend", "a Recommend button", "none on the plan", Result.FAIL, WHERE);
        }
        Locator section = sections.nth(plan);
        String planName = Text.squash(page.locator("[class*='PlanInfo-module__container']").nth(plan)
                .locator("[class*='PlanInfo-module__planName'], [class*='PlanInfo-module__optionName']").allInnerTexts().toString());
        section.getByText("Recommend").first().click();
        try {
            page.waitForCondition(() -> Text.squash(section.innerText()).equals("Recommended"), new Page.WaitForConditionOptions().setTimeout(10_000));
        } catch (com.microsoft.playwright.TimeoutError e) {
            return new Check("Recommend", "Recommended", "still '" + Text.squash(section.innerText()) + "'", Result.FAIL, WHERE);
        }
        long others = sections.all().stream().filter(other -> Text.squash(other.innerText()).equals("Recommended")).count();
        String highlight = String.valueOf(section.evaluate("e => getComputedStyle(e).backgroundColor"));
        boolean highlighted = !highlight.equals("rgba(0, 0, 0, 0)") && !highlight.equals("rgb(255, 255, 255)");
        String found = planName + ": Recommended" + (highlighted ? ", highlighted (" + highlight + ")" : ", not highlighted");
        return new Check("Recommend", "the plan is Recommended and highlighted", found + (others > 1 ? ", but " + others + " plans are Recommended" : ""),
                highlighted && others == 1 ? Result.PASS : Result.FAIL, WHERE);
    }

    /**
     * The downloaded comparison PDF: has every ticked feature, none of the others, and "Recommended" when a plan was recommended.
     * Only the feature rows are searched: they start after the plans' premiums ("₹18,314 / Yearly"), above them the plan names
     * can hold a feature's name ("Life Plus : With Accidental Death Benefit"), and the footer's disclaimer mentions "policy terms".
     */
    public List<Check> verifyPdf(String pdfText, List<String> ticked, List<String> notTicked, boolean recommended) {
        String body = pdfText.contains("Thank You") ? pdfText.substring(0, pdfText.indexOf("Thank You")) : pdfText;
        var premiums = java.util.regex.Pattern.compile("/\\s*(Yearly|Half[- ]?Yearly|Quarterly|Monthly|Single)").matcher(body);
        int rows = 0;
        while (premiums.find()) {
            rows = premiums.end();
        }
        String header = body.substring(0, rows);
        body = body.substring(rows);
        String key = Text.key(body);
        List<Check> checks = new ArrayList<>();
        List<String> missing = ticked.stream().filter(name -> !key.contains(Text.key(name))).toList();
        checks.add(new Check("PDF ticked features", String.valueOf(ticked), missing.isEmpty() ? "all in the PDF" : "missing " + missing,
                missing.isEmpty() ? Result.PASS : Result.FAIL, "comparison PDF"));
        List<String> extra = notTicked.stream().filter(name -> key.contains(Text.key(name))).toList();
        checks.add(new Check("PDF other features", "none of the " + notTicked.size() + " not ticked", extra.isEmpty() ? "none in the PDF" : "also has " + extra,
                extra.isEmpty() ? Result.PASS : Result.FAIL, "comparison PDF"));
        if (recommended) {
            boolean shows = Text.key(header).contains("recommended");
            checks.add(new Check("PDF Recommended", "Recommended", shows ? "Recommended" : "not in the PDF", shows ? Result.PASS : Result.FAIL, "comparison PDF"));
        }
        return checks;
    }

    /** "Differences": only the rows where the plans differ. */
    public void showDifferences() {
        page.locator("span[class*='DifferenceFilter-module__filter--']").filter(new Locator.FilterOptions().setHasText("Differences")).click();
        page.locator("span[class*='DifferenceFilter-module__selectedFilter']").filter(new Locator.FilterOptions().setHasText("Differences")).waitFor();
        Waits.wholePageLoaded(page);
    }
}
