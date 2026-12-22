package com.turtlemint.life.flow;

import com.microsoft.playwright.Page;
import com.turtlemint.life.bi.BiVerifier;
import com.turtlemint.life.bi.BiVerifier.Check;
import com.turtlemint.life.bi.BiVerifier.Expected;
import com.turtlemint.life.bi.BiVerifier.Result;
import com.turtlemint.life.bi.DetailsVerifier;
import com.turtlemint.life.bi.RiderPremiumVerifier;
import com.turtlemint.life.bi.RiderPremiumVerifier.Added;
import com.turtlemint.life.config.Settings;
import com.turtlemint.life.core.Steps;
import com.turtlemint.life.core.Text;
import com.turtlemint.life.data.Quote;
import com.turtlemint.life.data.TestCase;
import com.turtlemint.life.pages.BiDialog;
import com.turtlemint.life.pages.DetailsPage;
import com.turtlemint.life.pages.PlanCard;
import com.turtlemint.life.pages.ProfilePage;
import com.turtlemint.life.pages.QuoteFilters;
import com.turtlemint.life.pages.ResultsPage;
import com.turtlemint.life.pages.ShareButtons;
import com.turtlemint.life.pages.ComparePage;
import com.turtlemint.life.pages.ActivityPoints;
import com.turtlemint.life.pages.LeadsPage;
import com.turtlemint.life.data.TestCase.Feature;
import com.turtlemint.life.core.Waits;
import com.turtlemint.life.pages.TopPlansPage;
import io.qameta.allure.Allure;
import io.qameta.allure.model.Status;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/** The whole case, step by step: top plan, category, profile, quotes, BI. Start reading (or debugging) here. */
public final class LifeJourney {
    private final Settings settings;
    private final Page page;
    private final TestCase data;
    private final Path folder;
    private final Map<String, String> result;
    private final Steps steps;
    /** Total premium of the plan's other options, as View Details showed them (the lead may show one of them). */
    private final Map<String, Long> otherOptionPremiums = new LinkedHashMap<>();

    /** result receives the columns for results.xlsx as they become known. */
    public LifeJourney(Settings settings, Page page, TestCase data, Path folder, Map<String, String> result) {
        this.settings = settings;
        this.page = page;
        this.data = data;
        this.folder = folder;
        this.result = result;
        this.steps = new Steps(data.id(), page, folder);
    }

    public void run() {
        List<AssertionError> problems = new ArrayList<>(); // a wrong amount or share does not keep the later pages out of the report
        Set<Feature> features = data.features();
        ShareButtons share = new ShareButtons(page, folder);
        Allure.parameter("Functionality", features.isEmpty() ? "none"
                : features.stream().map(f -> f.sheetValue).collect(Collectors.joining(", ")));

        TopPlansPage plans = new TopPlansPage(page);
        String productCode = steps.get("Top Selling Plans", () ->
                plans.openTopPlans(settings.lifeHomeUrl(), data.insurer(), data.required("PlanName")));
        result.put("ProductCode", productCode);
        if (features.contains(Feature.SHARE_TOP_PLANS)) {
            collect(problems, () -> steps.runWithoutPicture("Share - Top Plans card", "same Top Selling Plans page as step 1, only scrolled", () -> {
                share.whatsApp("Top Plans card", () -> plans.shareButton().click());
                share.failIfBroken();
            }));
        }
        steps.run("Top plans - View Details", () -> plans.openDetails(productCode));
        steps.run("Get Quotes - category", () -> plans.getQuotes(data.get("Category")));
        plans.leaveCategory();

        ProfilePage profile = new ProfilePage(page);
        while (!profile.isFinished()) { // the category decides which steps come
            steps.run(profile.heading(), () -> profile.fillStep(data));
            profile.next();
        }

        ResultsPage quotes = new ResultsPage(page, settings.number("quoteTimeout", 90));
        steps.run("Quotes", () -> {
            result.put("OrderId", quotes.orderId());
            String tab = quotes.waitForQuotes(productCode);
            checkProfileSummary(quotes.profileSummary());
            result.put("Note", quotes.notExactMatch());
            if (!tab.isEmpty()) {
                steps.log("product found in tab " + tab);
            }
        });
        steps.run("Customize policy", () -> new QuoteFilters(page, quotes).apply(data, productCode));
        steps.run("All plans and add-ons", () -> steps.log(quotes.openEverything()));
        PlanCard plan = steps.get("Open plan", () -> quotes.openPlan(productCode, data.get("PlanOption")));
        String riders = data.addons().stream().map(TestCase.Addon::toString).collect(Collectors.joining(", "));
        result.put("Riders", riders);
        Allure.parameter("Riders", riders.isEmpty() ? "none" : riders);
        List<Added> added = steps.get("Add-ons with premium", () -> {
            List<Added> premiums = plan.selectAddons(data.addons());
            premiums.forEach(line -> steps.log(line.toString()));
            quotes.closeSupportPopup();
            return premiums;
        });
        if (!added.isEmpty()) {
            collect(problems, () -> steps.run("Check rider and final premium", () -> report("Rider_Checks", RiderPremiumVerifier.verify(added))));
        }
        Quote quote = steps.get("Check quote", () -> readAndCheck(plan));

        BiDialog dialog = new BiDialog(page, settings.number("biTimeout", 60));
        collect(problems, () -> {
            steps.runOnScreen("BI loads on screen", () -> openBi(dialog, plan));
            Path pdf = steps.getOnScreen("Download BI", () -> downloadBi(dialog));
            result.put("BI_File", pdf.toString());
            if (features.contains(Feature.SHARE_BI)) {
                collect(problems, () -> steps.runOnScreen("Share - BI popup", () -> {
                    share.whatsApp("BI popup", () -> dialog.shareButton().click());
                    quotes.closeSupportPopup();
                    share.failIfBroken();
                }));
            }
            steps.runOnScreen("Verify BI", () -> verifyBi(pdf, quote));
        });
        DetailsPage details = new DetailsPage(page);
        collect(problems, () -> photographDetails(dialog, plan, quote, details));
        // Each functionality on its own, after the journey's own checks, so it never changes what those show.
        if (features.contains(Feature.PDP_DOWNLOAD)) {
            collect(problems, () -> downloadsOnDetails(share, details));
        }
        if (features.contains(Feature.SHARE_PDP)) {
            // With ShareResult the same Share Plan page comes again from the quotes card: its pictures are kept there only.
            boolean picturesLater = features.contains(Feature.SHARE_RESULT);
            collect(problems, () -> sharePlanPage(share, "View Details Share Plan", () -> details.sharePlanButton().click(), !picturesLater));
        }
        if (features.contains(Feature.ACTIVITY_POINTS)) {
            collect(problems, () -> activityPoints(productCode));
        }
        if (features.contains(Feature.COMPARE)) {
            collect(problems, () -> compare(share, quotes, productCode, quote));
        }
        if (features.contains(Feature.SHARE_RESULT)) {
            collect(problems, () -> shareFromQuotes(share, productCode));
        }
        if (features.contains(Feature.LEAD)) { // last: the lead then shows what the case left it with
            collect(problems, () -> checkLead(quote));
        }
        if (!share.lines().isEmpty()) {
            result.put("Share_Checks", String.join("\n", share.lines()));
            Allure.addAttachment("Share checks", "text/plain", String.join("\n", share.lines()));
        }
        if (!problems.isEmpty()) {
            throw problems.size() == 1 ? problems.get(0)
                    : new AssertionError(problems.stream().map(Throwable::getMessage).collect(Collectors.joining("\n")), problems.get(0));
        }
    }

    private static void collect(List<AssertionError> problems, Runnable part) {
        try {
            part.run();
        } catch (AssertionError e) {
            problems.add(e);
        }
    }

    /** The chosen option first, then every other option of the plan (e.g. ROP), one step and picture each. */
    private void photographDetails(BiDialog dialog, PlanCard plan, Quote quote, DetailsPage details) {
        Map<String, String> box = new LinkedHashMap<>();
        steps.run("View Details page - " + quote.option(), () -> {
            dialog.close();
            plan.viewDetails();
            box.putAll(details.waitUntilLoaded(quote.plan()));
            steps.log("premium box: " + box);
        });
        AssertionError difference = null;
        try {
            steps.run("Check View Details", () -> {
                List<Check> checks = new ArrayList<>(DetailsVerifier.verify(box, quote));
                checks.add(videoCheck(details));
                report("Details_Checks", checks);
            });
        } catch (AssertionError e) {
            difference = e; // the other options are still wanted in the report
        }
        for (String option : details.otherOptions()) {
            steps.run("View Details page - " + option, () -> {
                Map<String, String> other = details.openOption(option);
                steps.log("premium box: " + other);
                other.forEach((label, value) -> {
                    if (label.startsWith("Total premium")) {
                        otherOptionPremiums.put(option, Text.digits(value));
                    }
                });
            });
        }
        if (difference != null) {
            throw difference;
        }
    }

    /** The plan's video on View Details must load and show its picture; a page without a video is only noted. */
    private static Check videoCheck(DetailsPage details) {
        try {
            String found = details.video();
            return found == null ? new Check("Video", "", "this page has no video", Result.INFO, "View Details")
                    : new Check("Video", "YouTube video shown", found, Result.PASS, "View Details");
        } catch (AssertionError | RuntimeException e) {
            return new Check("Video", "YouTube video shown", String.valueOf(e.getMessage()).lines().findFirst().orElse(""), Result.FAIL, "View Details");
        }
    }

    /** View Details (still open from the pictures): each Downloads entry (Brochure) and Download BI. */
    private void downloadsOnDetails(ShareButtons share, DetailsPage details) {
        steps.run("View Details - Downloads and Download BI", () -> {
            List<String> entries = details.openDownloadsMenu();
            steps.log("Downloads menu: " + entries);
            for (String entry : entries) {
                share.downloadOrOpen("View Details Downloads - " + entry, () -> details.clickDownloadsEntry(entry));
            }
            if (details.downloadBiButton().count() > 0) {
                details.downloadBiButton().scrollIntoViewIfNeeded();
                share.downloadOrOpen("View Details - Download BI", () -> details.downloadBiButton().click());
            }
            share.failIfBroken();
        });
    }

    /**
     * Quotes page Compare: this plan and a second one (another plan, else another option of this plan) are ticked,
     * Compare Plans opens the comparison, which must show this quote; then its Share, Download and Differences.
     */
    private void compare(ShareButtons share, ResultsPage quotes, String productCode, Quote quote) {
        ComparePage comparison = new ComparePage(page);
        boolean opened = steps.get("Compare - choose plans", () -> {
            openQuotes(productCode);
            PlanCard mine = quotes.openPlan(productCode, data.get("PlanOption"));
            PlanCard other = quotes.otherPlan(productCode, mine.name().replaceAll("^.* - ", ""));
            if (other == null) {
                steps.log("Compare needs two plans; the quotes show only " + mine.name());
                report("Compare_Checks", List.of(new Check("Compare", "two plans", "only " + mine.name() + " is shown", Result.INFO, "quotes page")));
                return false;
            }
            steps.log("comparing " + mine.name() + " with " + other.name() + " (bar: " + comparison.compare(mine, other) + ")");
            return true;
        });
        if (!opened) {
            return;
        }
        steps.run("Compare page", () -> report("Compare_Checks", comparison.verify(quote, data.finalSumAssured())));
        List<AssertionError> broken = new ArrayList<>();
        collect(broken, () -> steps.run("Compare page - Share and Download", () -> {
            share.shareAnyKind("Compare page Share", () -> comparison.shareButton().click());
            share.downloadOrOpen("Compare page - Download", () -> comparison.downloadButton().click());
            share.failIfBroken();
        }));
        // After Share and Download, so they share the comparison as it first comes; switched off again before Differences.
        steps.run("Compare page - Customize Compare on", () -> failIfFailed(comparison.customize(true)));
        List<String> allFeatures = new ArrayList<>();
        List<String> ticked = new ArrayList<>();
        collect(broken, () -> {
            steps.run("Compare page - Preview ticked features", () -> {
                allFeatures.addAll(comparison.features());
                ticked.addAll(comparison.tickSome(3)); // a few, not all
                steps.log("ticked " + ticked + " of " + allFeatures.size() + " features");
                failIfFailed(comparison.preview(ticked));
            });
            steps.run("Compare page - Recommend", () -> failIfFailed(comparison.recommend(0))); // the case's own plan
            steps.run("Compare page - Download ticked features", () -> {
                Path pdf = share.downloadFile("Compare page ticked features", () -> comparison.downloadButton().click());
                List<String> others = allFeatures.stream().filter(name -> !ticked.contains(name)).toList();
                List<Check> checks = comparison.verifyPdf(BiVerifier.textOf(pdf), ticked, others, true);
                report("Compare_Checks", checks);
                checks.stream().filter(check -> check.result() == Result.FAIL).findFirst()
                        .ifPresent(check -> { throw new AssertionError(check.field() + ": " + check.found()); });
            });
        });
        steps.run("Compare page - Differences", () -> {
            failIfFailed(comparison.customize(false));
            comparison.showDifferences();
        });
        if (!broken.isEmpty()) {
            throw broken.get(0);
        }
    }

    /**
     * Quotes page "Activity Points" toggle: on (as the page opens) the plan's card shows its Activity Points; switched
     * off they are hidden on every card; switched on again they come back. Each state is photographed.
     */
    private void activityPoints(String productCode) {
        ActivityPoints points = new ActivityPoints(page, productCode);
        List<Check> checks = new ArrayList<>();
        steps.run("Activity Points - on", () -> {
            openQuotes(productCode);
            checks.add(points.check(true));
        });
        steps.run("Activity Points - off", () -> {
            points.toggle(false);
            checks.add(points.check(false));
        });
        steps.run("Activity Points - on again", () -> {
            points.toggle(true);
            checks.add(points.check(true));
        });
        steps.run("Check Activity Points", () -> report("ActivityPoints_Checks", checks));
    }

    /** This order's quotes page, loaded (also after Share Plan or Compare left it). */
    private void openQuotes(String productCode) {
        page.navigate(page.url().replaceAll("/life-insurance/.*", "/life-insurance/results/" + result.get("OrderId")));
        page.locator("#listItem-" + productCode + "-viewDetails").first().waitFor(
                new com.microsoft.playwright.Locator.WaitForOptions().setTimeout(settings.number("quoteTimeout", 90) * 1000.0));
        Waits.wholePageLoaded(page);
    }

    /**
     * Pro dashboard, Leads: this order's lead (found by its order id) must show the case's name, gender, age and
     * premium; Lead Details' View Quotes must open this order's quotes again.
     */
    private void checkLead(Quote quote) {
        LeadsPage leads = new LeadsPage(page, settings.loginUrl().replace("/signup", "/dashboard"));
        LeadsPage.Lead lead = steps.get("Lead - Leads list", () -> {
            LeadsPage.Lead found = leads.find(result.get("OrderId"));
            steps.log("lead " + found + (leads.failedTries().isEmpty() ? "" : ", list tries that failed: " + leads.failedTries()));
            leads.card(found);
            return found;
        });
        List<Check> checks = new ArrayList<>();
        checks.add(new Check("Lead", "order " + lead.orderId(), lead.leadId() + ", " + lead.vertical() + ", stage " + lead.stage()
                + ", " + (lead.position() + 1) + ". on the list", Result.INFO, "Leads list"));
        String details = steps.get("Lead - Lead Details", () -> leads.openDetails(leads.card(lead)));
        checks.add(contains(details, "Name", data.get("Name")));
        checks.add(contains(details, "Product", "Life Insurance"));
        checks.add(contains(details, "Gender, age", data.get("Gender") + ", " + data.age() + " Age"));
        checks.add(leadPremium(lead.premium(), quote));
        steps.run("Lead - View Quotes", () -> {
            Page opened = leads.viewQuotes();
            Waits.wholePageLoaded(opened);
            boolean same = opened.url().contains(lead.orderId());
            checks.add(new Check("View Quotes opens", "order " + lead.orderId(), opened.url(), same ? Result.PASS : Result.FAIL, "Lead Details"));
            if (opened != page) {
                opened.close();
            }
        });
        steps.run("Check lead", () -> report("Lead_Checks", checks));
    }

    private static Check contains(String text, String field, String expected) {
        boolean found = Text.key(text).contains(Text.key(expected));
        return new Check(field, expected, found ? expected : "not shown", found ? Result.PASS : Result.FAIL, "Lead Details");
    }

    /** The case's premium; another option's premium is a warning: the lead keeps the last option opened on View Details. */
    private Check leadPremium(long shown, Quote quote) {
        if (shown == quote.premium()) {
            return new Check("Premium", String.valueOf(quote.premium()), String.valueOf(shown), Result.PASS, "the lead");
        }
        String option = otherOptionPremiums.entrySet().stream().filter(e -> e.getValue() == shown).map(Map.Entry::getKey).findFirst().orElse(null);
        return option != null
                ? new Check("Premium", String.valueOf(quote.premium()), shown + " (premium of '" + option
                        + "', the last option opened on View Details)", Result.WARN, "the lead")
                : new Check("Premium", String.valueOf(quote.premium()), String.valueOf(shown), Result.FAIL, "the lead");
    }

    /** Back on the quotes page: the plan card's Share opens the Share Plan page. */
    private void shareFromQuotes(ShareButtons share, String productCode) {
        sharePlanPage(share, "Quotes card Share", () -> {
            openQuotes(productCode);
            page.locator("#listItem-" + productCode + "-sharePlan").first().click();
        });
    }

    /** Opens the Share Plan page, then one step (and picture) per document: shown, WhatsApp, Copy Link, Download. */
    private void sharePlanPage(ShareButtons share, String where, Runnable open) {
        sharePlanPage(share, where, open, true);
    }

    private void sharePlanPage(ShareButtons share, String where, Runnable open, boolean pictures) {
        List<String> documents = steps.get("Share - " + where, () -> {
            List<String> shown = share.openSharePlan(open);
            steps.log("Share Plan page documents: " + shown);
            return shown;
        });
        List<AssertionError> broken = new ArrayList<>();
        for (String document : documents) {
            Runnable check = () -> {
                share.sharePlanDocument(where, document);
                share.failIfBroken();
            };
            collect(broken, () -> {
                if (pictures) {
                    steps.runOnScreen("Share Plan page - " + document, check);
                } else {
                    steps.runWithoutPicture("Share Plan page - " + document,
                            "The same Share Plan page is shown under 'Share - Quotes card Share'", check);
                }
            });
        }
        if (!broken.isEmpty()) {
            throw new AssertionError(broken.stream().map(Throwable::getMessage).collect(Collectors.joining("\n")));
        }
    }

    /** "Automation Test, 36 Male, Income 15 L": the insured's age and gender. */
    private void checkProfileSummary(String shown) {
        String person = ", " + data.age() + " " + data.get("Gender");
        if (!shown.toLowerCase().contains(person.toLowerCase())) {
            throw new AssertionError("Quotes page is for '" + shown + "', expected '" + person.substring(2) + "'");
        }
    }

    /** The card itself must follow the sheet before its BI is worth checking. */
    private Quote readAndCheck(PlanCard plan) {
        Quote quote = plan.read();
        steps.log(quote.toString());
        result.put("QuotedPlan", quote.plan() + " - " + quote.option());
        result.put("Premium", String.valueOf(quote.premium()));
        result.put("PolicyTerm", String.valueOf(quote.policyTerm()));
        result.put("PayTerm", String.valueOf(quote.payTerm()));

        if (quote.investment()) {
            expect("Investment", Text.amount(data.required("InvestmentAmount")), quote.premium(), quote.premiumRounding());
        } else {
            String benefit = quote.details().replaceAll(".*Death Benefit (₹ ?[0-9.,]+ ?[A-Za-z]*).*", "$1");
            expect("Death benefit", data.finalSumAssured(), Text.rupees(benefit), 0);
        }
        if (data.get("CoverUptoAge").matches("\\d.*")) {
            expect("Policy term", Text.digits(data.get("CoverUptoAge")) - data.age(), quote.policyTerm(), 0);
        }
        String payTerm = data.has("PayForYears") ? data.get("PayForYears") : data.get("PayTerm");
        if (!payTerm.isEmpty() && result.get("Note").isEmpty()) {
            expect("Payment term", Text.digits(payTerm), quote.payTerm(), 0);
        }
        if (quote.investment() && data.has("PolicyTerm") && policyTerm(quote) > 0 && result.get("Note").isEmpty()) {
            expect("Policy term", Text.digits(data.get("PolicyTerm")), policyTerm(quote), 0);
        }
        for (TestCase.Addon addon : data.addons()) {
            Quote.Rider rider = quote.riders().stream().filter(r -> Text.same(r.name(), addon.name())).findFirst()
                    .orElseThrow(() -> new AssertionError("Add-on '" + addon.name() + "' is not ticked. Ticked: " + quote.riders()));
            if (!addon.cover().isEmpty() && rider.cover() > 0) {
                expect(addon.name() + " cover", Text.amount(addon.cover()), rider.cover(), rider.coverRounding());
            }
        }
        if (data.has("ExpectedPremium")) {
            expect("Premium", Text.rupees(data.get("ExpectedPremium")), quote.premium(), quote.investment() ? quote.premiumRounding() : 0);
        }
        return quote;
    }

    /** From the card's policy term, or its "Death Cover till age 51"; 0 when it shows neither. */
    private int policyTerm(Quote quote) {
        Matcher tillAge = Pattern.compile("Death Cover till age (\\d+)").matcher(quote.details());
        return quote.policyTerm() > 0 ? quote.policyTerm() : tillAge.find() ? Integer.parseInt(tillAge.group(1)) - data.age() : 0;
    }

    private static void expect(String what, long expected, long actual, long tolerance) {
        if (Math.abs(expected - actual) > tolerance) {
            throw new AssertionError(what + " on the card is " + actual + ", expected " + expected);
        }
    }

    private void openBi(BiDialog dialog, PlanCard plan) {
        try {
            dialog.open(plan.biButton(), settings.number("biTries", 3));
            result.put("BI_OnScreen", "Yes");
        } catch (AssertionError e) {
            result.put("BI_OnScreen", "No");
            saveTimeline(dialog); // still useful when the official BI is missing
            throw e;
        } finally {
            if (!dialog.failedTries().isEmpty()) {
                steps.log("BI tries that failed: " + dialog.failedTries());
                result.put("BI_FailedTries", String.join("\n", dialog.failedTries()));
            }
        }
    }

    private Path downloadBi(BiDialog dialog) {
        Path pdf = dialog.download(folder);
        saveTimeline(dialog);
        return pdf;
    }

    private void saveTimeline(BiDialog dialog) {
        try {
            Path timeline = dialog.downloadTimeline(folder);
            result.put("Timeline_File", timeline == null ? "" : timeline.toString());
        } catch (RuntimeException e) { // extra document: note the problem, the official BI decides the case
            steps.log("Benefit Timeline was not downloaded: " + e.getMessage());
            result.put("Timeline_File", "download failed");
        }
    }

    private void verifyBi(Path pdf, Quote quote) {
        // The sheet decides; the card only where the sheet leaves a value to the site.
        int payTerm = data.has("PayForYears") ? years("PayForYears") : !data.isTerm() && data.has("PayTerm") ? years("PayTerm") : quote.payTerm();
        int policyTerm = data.get("CoverUptoAge").matches("\\d.*") ? years("CoverUptoAge") - data.age()
                : !data.isTerm() && data.has("PolicyTerm") ? years("PolicyTerm") : policyTerm(quote);
        boolean otherProposer = names().size() > 1;
        Expected expected = new Expected(names(), data.age(), otherProposer ? data.ageOf("Proposer_DOB") : 0, data.get("Gender"),
                quote.investment() ? null : data.is("Tobacco", "Yes"), quote.plan(), quote.option(),
                quote.investment() && !data.has("SumAssured") ? 0 : data.finalSumAssured(), policyTerm, payTerm,
                data.has("PaymentFrequency") ? data.get("PaymentFrequency") : "Yearly",
                quote.investment() ? Text.amount(data.get("InvestmentAmount")) : quote.premium(),
                quote.investment() ? quote.riders().stream().mapToLong(Quote.Rider::premium).sum() : 0, quote.riders());
        report("BI_Checks", new BiVerifier(BiVerifier.textOf(pdf)).verify(expected));
    }

    /** Every check becomes a line in the Allure step and in results.xlsx; a FAIL among them fails the step. */
    /** Reports one Compare check; a failed one fails its step. */
    private void failIfFailed(Check check) {
        report("Compare_Checks", List.of(check));
        if (check.result() == Result.FAIL) {
            throw new AssertionError(check.field() + ": " + check.found());
        }
    }

    private void report(String column, List<Check> checks) {
        String report = lines(checks);
        steps.log(column + "\n" + report);
        result.merge(column, report, (earlier, more) -> earlier + "\n" + more); // a column can get checks from several steps
        checks.forEach(check -> Allure.step(check.toString(), switch (check.result()) {
            case PASS -> Status.PASSED;
            case FAIL -> Status.FAILED;
            case WARN -> Status.BROKEN; // yellow in the report; does not fail the case
            case INFO -> Status.SKIPPED; // grey: nothing to compare with
        }));
        List<Check> failed = checks.stream().filter(c -> c.result() == Result.FAIL).toList();
        if (!failed.isEmpty()) {
            throw new AssertionError(column.replace("_Checks", "").replace("Rider", "Rider premium").replace("Details", "View Details") + " does not match:\n" + lines(failed));
        }
    }

    private int years(String column) {
        return (int) Text.digits(data.get(column));
    }

    /** People the BI must name: the insured, and the proposer when that is someone else. */
    private List<String> names() {
        return !data.isTerm() && data.has("Proposer_Name") && data.is("ProposerIsInsured", "No")
                ? List.of(data.get("Name"), data.get("Proposer_Name")) : List.of(data.get("Name"));
    }

    private static String lines(List<Check> checks) {
        return checks.stream().map(Check::toString).collect(Collectors.joining("\n"));
    }
}
