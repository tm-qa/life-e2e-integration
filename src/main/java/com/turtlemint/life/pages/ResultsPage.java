package com.turtlemint.life.pages;

import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.options.WaitForSelectorState;
import com.turtlemint.life.core.Text;
import com.turtlemint.life.core.Waits;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/** Quotes page: waits for the quotes and finds the plan card. Filters are in {@link QuoteFilters}, one plan in {@link PlanCard}. */
public final class ResultsPage {
    private static final String CARD = "//div[contains(@class,'ResultCard-module__card--')]";

    private static final String SUPPORT_NO = "[class*='testLeadModal'] button:has-text('No')";

    private final Page page;
    private final int quoteTimeoutMs;

    public ResultsPage(Page page, int quoteTimeoutSeconds) {
        this.page = page;
        this.quoteTimeoutMs = quoteTimeoutSeconds * 1000;
        // "Do you need support with this lead?" comes back every few seconds and covers the page: always answer No.
        // The click is sent straight to the button, because the BI popup may lie over it.
        page.addLocatorHandler(page.locator(SUPPORT_NO),
                button -> button.dispatchEvent("click"), new Page.AddLocatorHandlerOptions().setNoWaitAfter(true));
    }

    /**
     * Waits for the quotes and opens the tab that has this product: under Pension, for example, Sanchay Plus is not in
     * the first tab but under Guaranteed. Returns the tab's name, or "" when the first one was right.
     */
    public String waitForQuotes(String productCode) {
        page.locator("text=/\\d+ .*Plans? Found/").waitFor(new Locator.WaitForOptions().setTimeout(quoteTimeoutMs));
        if (settles() && hasProduct(productCode)) {
            return "";
        }
        for (String tab : List.of("Pension", "Guaranteed", "Participating", "ULIP")) {
            Locator button = page.locator("[role=button][title='" + tab + "']");
            if (button.count() > 0) {
                button.click();
                if (settles() && hasProduct(productCode)) {
                    return tab;
                }
            }
        }
        throw new AssertionError("Product " + productCode + " has no quote for this input, in any tab. Last tab shows: "
                + (plansShown().isEmpty() ? "no plans" : plansShown()));
    }

    private boolean hasProduct(String productCode) {
        return page.locator("[id='listItem-" + productCode + "-viewDetails']").count() > 0;
    }

    /** "Automation Test, 36 Male, Income 15 L" at the top right. */
    public String profileSummary() {
        return Text.squash(page.getByText(Pattern.compile(", \\d+ (Male|Female)")).first().innerText());
    }

    /** Set when the site has no plan for the exact terms and shows the nearest ones instead; else empty. */
    public String notExactMatch() {
        return page.getByText("Exact matches not found").count() > 0
                ? "Site: exact matches not found, showing a plan with another payment or policy term" : "";
    }

    public boolean showsOnly(String productCode) {
        return plansShown().stream().allMatch(plan -> plan.startsWith(productCode + " "));
    }

    public String orderId() {
        return page.url().replaceAll(".*/results/([^/?#]+).*", "$1");
    }

    /**
     * The card of this product code (its buttons have ids like listItem-P124-viewDetails), with the wanted option
     * opened from "N more options" if the card shows another one.
     */
    public PlanCard openPlan(String productCode, String option) {
        Locator main = page.locator(CARD + "[not(ancestor::div[contains(@class,'ResultCard-module__card--')])]"
                + "[.//button[@id=" + Text.xpath("listItem-" + productCode + "-viewDetails") + "]]").first();
        if (!Waits.appears(main, 20_000)) {
            throw new AssertionError("Product code " + productCode + " is not in the quotes. Shown: " + plansShown());
        }
        if (option.isEmpty() || Text.same(main.locator("xpath=" + PlanCard.SUBTITLE).innerText(), option)) {
            return new PlanCard(page, main, this, productCode);
        }
        Locator opened = main.locator("xpath=." + CARD + "[" + PlanCard.SUBTITLE + "[" + Text.xpathSame(".", option) + "]]").first();
        if (opened.count() == 0) { // not opened yet: its closed row has a "Show"
            Locator rows = main.locator("[id*='-options-item-']");
            Locator row = main.locator("//div[contains(@id,'-options-item-')][.//span[" + Text.xpathSame(".", option) + "]]");
            Locator showMore = main.getByText(Pattern.compile("^Show \\d+ more options?$"));
            if (row.count() == 0 && showMore.count() > 0) {
                showMore.click();
            }
            if (!Waits.appears(row.first(), 5_000)) {
                List<String> offered = new ArrayList<>(main.locator("[class*='ResultCard-module__subtitle']").allInnerTexts());
                rows.allInnerTexts().forEach(t -> offered.add(t.strip().lines().findFirst().orElse("")));
                throw new AssertionError("Product " + productCode + " has no option '" + option + "'. Options: " + offered);
            }
            showButton(row.first()).click();
        }
        opened.waitFor();
        waitUntilSettled();
        return new PlanCard(page, opened, this, productCode);
    }

    /**
     * A second plan to compare with: another plan's card on the page, else another option of this product (the card
     * shown when this option was opened from a row, or the first row not yet opened). Null when there is none.
     */
    public PlanCard otherPlan(String productCode, String option) {
        Locator others = page.locator(CARD + "[not(ancestor::div[contains(@class,'ResultCard-module__card--')])]"
                + "[not(.//button[@id=" + Text.xpath("listItem-" + productCode + "-viewDetails") + "])]");
        if (others.count() > 0) {
            return new PlanCard(page, others.first(), this, "");
        }
        Locator main = page.locator(CARD + "[not(ancestor::div[contains(@class,'ResultCard-module__card--')])]"
                + "[.//button[@id=" + Text.xpath("listItem-" + productCode + "-viewDetails") + "]]").first();
        if (!option.isEmpty() && !Text.same(main.locator("xpath=" + PlanCard.SUBTITLE).innerText(), option)) {
            return new PlanCard(page, main, this, productCode);
        }
        Locator rows = main.locator("[id*='-options-item-']");
        Locator showMore = main.getByText(Pattern.compile("^Show \\d+ more options?$"));
        if (rows.count() == 0 && showMore.count() > 0) {
            showMore.click();
        }
        if (!Waits.appears(rows.first(), 3_000)) {
            return null;
        }
        String name = rows.first().innerText().strip().lines().findFirst().orElse("");
        return openPlan(productCode, name);
    }

    /** "Show v" is the block right after an option's row; it opens a full card (same title, option as subtitle). */
    private static Locator showButton(Locator optionRow) {
        return optionRow.locator("xpath=following-sibling::div[1]");
    }

    /** For the picture of all quotes: opens "Show N more options", every option and all add-on lists. Returns what it found. */
    public String openEverything() {
        Locator showMore = page.getByText(Pattern.compile("^Show \\d+ more options?$"));
        while (showMore.count() > 0) {
            showMore.first().click();
            page.waitForTimeout(500);
        }
        List<String> options = new ArrayList<>();
        // An opened option replaces its row by a card, so always take the first row that is still closed.
        Locator closed = page.locator("//div[contains(@id,'-options-item-')][following-sibling::div[1][normalize-space(.)='Show']]");
        while (closed.count() > 0) {
            int before = closed.count();
            options.add(closed.first().innerText().strip().lines().findFirst().orElse(""));
            showButton(closed.first()).click();
            page.waitForCondition(() -> closed.count() < before);
        }
        int addonLists = 0;
        for (Locator card : page.locator(CARD).all()) {
            addonLists += new PlanCard(page, card, this, "").showAddons() ? 1 : 0;
        }
        settles();
        closeSupportPopup();
        return "more options: " + options + ", add-on lists opened: " + addonLists;
    }

    /** So that it does not cover a picture. */
    public void closeSupportPopup() {
        Locator no = page.locator(SUPPORT_NO);
        if (no.count() > 0 && no.first().isVisible()) {
            no.first().dispatchEvent("click");
            no.first().waitFor(new Locator.WaitForOptions().setState(WaitForSelectorState.HIDDEN));
        }
    }

    /** "P124 iProtect Smart Plus" for each card. */
    private List<String> plansShown() {
        return page.locator("[id^='listItem-'][id$='-viewDetails']").all().stream()
                .map(button -> button.getAttribute("id").replaceAll("listItem-(.*)-viewDetails", "$1") + " "
                        + Text.squash(button.locator("xpath=ancestor::div[contains(@class,'ResultCard-module__card--')][1]")
                        .locator("[class*='ResultCard-module__title']").first().innerText()))
                .toList();
    }

    void waitUntilSettled() {
        if (!settles()) {
            throw new AssertionError("The site has no plans for this input");
        }
    }

    /** Quotes arrive one by one and reload after each change: waits until the cards stop changing; false = no plans. */
    private boolean settles() {
        long deadline = System.currentTimeMillis() + quoteTimeoutMs;
        String last = "";
        int same = 0;
        int noPlans = 0;
        while (System.currentTimeMillis() < deadline) {
            page.waitForTimeout(500);
            String now = String.join("|", page.locator("[class*='ResultCard-module__card--']").allInnerTexts());
            same = !now.isEmpty() && now.equals(last) ? same + 1 : 0;
            last = now;
            if (same >= 7) { // 3.5 seconds without a change
                return true;
            }
            // Also shown for a moment while quotes are still coming, so only believe it when it stays.
            noPlans = page.getByText("There are no plans to match").count() > 0 ? noPlans + 1 : 0;
            if (noPlans >= 12) { // 6 seconds
                return false;
            }
        }
        throw new AssertionError(last.isEmpty() ? "No quotes are shown" : "Quotes kept changing for " + quoteTimeoutMs / 1000 + "s");
    }
}
