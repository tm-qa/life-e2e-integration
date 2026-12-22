package com.turtlemint.life.pages;

import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.TimeoutError;
import com.microsoft.playwright.options.WaitForSelectorState;
import com.turtlemint.life.bi.RiderPremiumVerifier.Added;
import com.turtlemint.life.core.Text;
import com.turtlemint.life.core.Waits;
import com.turtlemint.life.data.Quote;
import com.turtlemint.life.data.TestCase;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** One plan on the quotes page: its add-ons, premium and terms, and its Benefit Illustration button. */
public final class PlanCard {
    static final String TITLE = "./div[1]//p[contains(@class,'ResultCard-module__title')]";
    static final String SUBTITLE = "./div[1]//p[contains(@class,'ResultCard-module__subtitle')]";
    private static final Pattern TERMS = Pattern.compile("(\\d+) yrs ?/ ?(\\d+) yrs");
    private static final Pattern INSTALMENT = Pattern.compile("₹ ?([0-9.,]+) ?(Cr|L|K|) ?(Yearly|Half|Quarterly|Monthly|Single|One)");

    private final Page page;
    private final ResultsPage results;
    private final String productCode;
    private final String option;
    private final Map<String, Long> premiumRise = new HashMap<>();
    private final List<Added> added = new ArrayList<>();
    private Locator card;
    private String own;

    PlanCard(Page page, Locator card, ResultsPage results, String productCode) {
        this.page = page;
        this.results = results;
        this.productCode = productCode;
        this.option = Text.squash(card.locator("xpath=" + SUBTITLE).first().innerText());
        use(card);
    }

    /** Options open as cards inside a card. own keeps to the parts of this card, not of those inside it. */
    private void use(Locator card) {
        this.card = card;
        this.own = "[count(ancestor::div[contains(@class,'ResultCard-module__card--')])="
                + card.locator("xpath=ancestor-or-self::div[contains(@class,'ResultCard-module__card--')]").count() + "]";
    }

    /** Ticks the add-ons; after each it waits for the rider premium and then the final premium. Returns both, to be checked. */
    public List<Added> selectAddons(List<TestCase.Addon> addons) {
        if (addons.isEmpty()) {
            return added;
        }
        if (!showAddons()) {
            throw new AssertionError("This plan offers no add-ons, but these are asked for: " + addons);
        }
        for (TestCase.Addon addon : addons) {
            boolean last = addon == addons.get(addons.size() - 1);
            for (int attempt = 1; !tick(addon, last); attempt++) { // the support popup can swallow a click
                if (attempt == 3) {
                    throw new AssertionError("Add-on '" + addon.name() + "' did not stay ticked, premium ₹" + premium());
                }
            }
        }
        return added;
    }

    private Locator row(TestCase.Addon addon) {
        Locator row = card.locator("//div[contains(@class,'Addons-module__item')][.//p[" + Text.xpathSame(".", addon.name()) + "]]" + own);
        if (!Waits.appears(row, 5_000)) {
            throw new AssertionError("No add-on '" + addon.name() + "'. Add-ons: "
                    + card.locator("//p[contains(@class,'Addons-module__name')]" + own).allInnerTexts());
        }
        return row;
    }

    /** False when the click had no effect. */
    private boolean tick(TestCase.Addon addon, boolean last) {
        results.closeSupportPopup();
        Locator row = row(addon);
        if (row.locator("input[type=checkbox]").isChecked()) {
            return true;
        }
        long before = isInvestment() ? 0 : premium();
        long started = System.currentTimeMillis();
        row.locator(".ant-checkbox-wrapper").click();
        fillAddonPopup(row, addon);
        slow(addon, "tick and popup", started);
        // Tata: some add-ons only work together with another one; the site then ticks both once the next is chosen.
        Locator notAlone = row.getByText("can't be selected alone");
        try {
            page.waitForCondition(() -> {
                results.closeSupportPopup();
                return isFoldedAway() || notAlone.count() > 0
                        || (isInvestment() ? row.locator("input[type=checkbox]").isChecked() : premium() != before);
            }, new Page.WaitForConditionOptions().setTimeout(15_000));
        } catch (TimeoutError e) {
            slow(addon, "premium did not change", started);
            return false;
        }
        slow(addon, "premium changed", started);
        if (!isFoldedAway() && notAlone.count() > 0) {
            if (last) {
                throw new AssertionError("Add-on '" + addon.name() + "': " + Text.squash(notAlone.innerText()));
            }
            return true;
        }
        results.waitUntilSettled();
        if (isFoldedAway()) { // Tata sorts the options again after each add-on
            use(results.openPlan(productCode, option).card);
            showAddons();
        }
        slow(addon, "quotes settled", started);
        Locator ticked = row(addon);
        long riderPremium = waitForRiderPremium(ticked);
        if (!isInvestment() && riderPremium > 0) {
            waitForFinalPremium(before + riderPremium);
        }
        slow(addon, "rider and final premium", started);
        if (!ticked.locator("input[type=checkbox]").isChecked()) {
            return false;
        }
        if (!isInvestment()) { // investment cards round to lakhs, so a small add-on does not show in the amount
            if (premium() <= before) {
                throw new AssertionError("Premium went from ₹" + before + " to ₹" + premium() + " after adding '" + addon.name() + "'");
            }
            premiumRise.put(Text.key(addon.name()), premium() - before);
        }
        added.add(new Added(addon.name(), riderPremium, before, isInvestment() ? 0 : premium()));
        return true;
    }

    /** Logs a part of ticking an add-on that took long, so a slow run shows where the time went. */
    private static void slow(TestCase.Addon addon, String part, long started) {
        long seconds = (System.currentTimeMillis() - started) / 1000;
        if (seconds >= 20) {
            System.out.println(addon.name() + ": " + part + " after " + seconds + "s");
        }
    }

    private boolean isFoldedAway() {
        Locator subtitle = card.locator("xpath=" + SUBTITLE);
        return subtitle.count() == 0 || !Text.same(subtitle.first().innerText(), option);
    }

    /** Opens "View N available addons"; false when the plan has none. */
    boolean showAddons() {
        Locator items = card.locator("//div[contains(@class,'Addons-module__item')]" + own);
        Locator toggle = card.locator("//*[contains(normalize-space(.),'available addon')][not(*[contains(normalize-space(.),'available addon')])]" + own);
        if (items.count() == 0) {
            if (toggle.count() == 0) {
                return false;
            }
            toggle.first().click();
            items.first().waitFor();
        }
        return true;
    }

    /** First the rider's own premium comes; 0 when the site shows none in its row (ICICI Health Protect). */
    private long waitForRiderPremium(Locator item) {
        Locator price = item.locator("//p[contains(@class,'Addons-module__price')][contains(.,'₹')]");
        return Waits.appears(price, 8_000) ? Text.rupees(price.innerText()) : 0;
    }

    /** Then the final premium follows. Not an error here if it differs: the checks compare every amount later. */
    private void waitForFinalPremium(long expected) {
        try {
            page.waitForCondition(() -> Math.abs(premium() - expected) <= 1, new Page.WaitForConditionOptions().setTimeout(10_000));
        } catch (TimeoutError e) {
            System.out.println("Final premium is ₹" + premium() + ", with the rider ₹" + expected + " was expected");
        }
    }

    /** This card's "Compare" tick box. */
    public Locator compareBox() {
        return card.locator("//span[normalize-space(.)='Compare']" + own + "/preceding-sibling::label//input").first();
    }

    /** "iProtect Smart Plus - Life". */
    public String name() {
        return Text.squash(card.locator("xpath=" + TITLE).first().innerText()) + " - " + option;
    }

    /** Leaves the quotes page: use it as the last step. */
    public void viewDetails() {
        card.locator("//button[normalize-space(.)='View Details']" + own).first().click();
    }

    /** Most add-ons ask for a package and cover amount in a popup; some are applied straight away. */
    private void fillAddonPopup(Locator item, TestCase.Addon addon) {
        Locator popup = page.locator(".ant-modal-content:has(button:has-text('Get Add-On'))").locator("visible=true").first();
        Locator get = popup.locator("button:has-text('Get Add-On')");
        boolean wantsPopup = !addon.option().isEmpty() || !addon.cover().isEmpty();
        if (!Waits.appears(get, 3_000)) {
            if (!wantsPopup) {
                return;
            }
            item.locator("article").click(); // the cover amount next to the name opens the same popup
            if (!Waits.appears(get, 5_000)) {
                throw new AssertionError("Add-on '" + addon.name() + "' has no option or cover amount to choose");
            }
        }
        for (String answer : addon.option().split(";")) {
            if (!answer.isBlank()) {
                answer(popup, addon, answer.trim());
            }
        }
        if (!addon.cover().isEmpty()) {
            popup.locator("input[inputmode=numeric]").fill(String.valueOf(Text.amount(addon.cover())));
        }
        if (!get.isEnabled()) {
            throw new AssertionError("'Get Add-On' stays disabled for '" + addon.name() + "'. Popup: " + Text.squash(popup.innerText())
                    + ". Write it in the Addons cell, e.g. name : Return of Premium=No : 100000");
        }
        get.click();
        get.waitFor(new Locator.WaitForOptions().setState(WaitForSelectorState.HIDDEN));
    }

    /** "20 CI Package", or "Return of Premium=No" when the popup asks several questions; buttons, radios and lists. */
    private void answer(Locator popup, TestCase.Addon addon, String answer) {
        String value = answer.substring(answer.indexOf('=') + 1).trim();
        Locator question = popup;
        if (answer.contains("=")) {
            question = popup.locator("//span[" + Text.xpathSame(".", answer.substring(0, answer.indexOf('=')).trim()) + "]/following-sibling::div[1]");
            if (question.count() == 0) {
                throw new AssertionError("Add-on '" + addon.name() + "' does not ask '" + answer + "'. Popup: " + Text.squash(popup.innerText()));
            }
            if (question.locator(".ant-select-selector").count() > 0) {
                question.locator(".ant-select-selector").click();
                question = page.locator(".ant-select-dropdown").locator("visible=true").first();
                question.waitFor();
            }
        }
        Locator choice = question.locator("//*[self::button or self::label or contains(@class,'ant-select-item-option-content')][" + Text.xpathSame(".", value) + "]");
        if (choice.count() == 0) {
            throw new AssertionError("Add-on '" + addon.name() + "' has no option '" + answer + "'. Options: "
                    + question.locator("[class*='chip'], label, .ant-select-item-option-content").allInnerTexts());
        }
        choice.first().click();
    }

    public Quote read() {
        String header = Text.squash(card.locator("xpath=./div[1]").innerText());
        String details = Text.squash(card.locator("xpath=./div[2]").innerText());
        Matcher terms = TERMS.matcher(details);
        if (!terms.find()) {
            throw new IllegalStateException("No payment term on the card: " + details);
        }
        // Investment plans may show the income term here instead.
        int policyTerm = details.contains("Policy Term") ? Integer.parseInt(terms.group(2)) : 0;
        String plan = Text.squash(card.locator("xpath=" + TITLE).innerText());
        String option = Text.squash(card.locator("xpath=" + SUBTITLE).innerText());
        if (!isInvestment()) {
            return new Quote(plan, option, false, premium(), 1, Integer.parseInt(terms.group(1)), policyTerm, details, riders());
        }
        Matcher instalment = INSTALMENT.matcher(header);
        if (!instalment.find()) {
            throw new IllegalStateException("No yearly/monthly amount on the card: " + header);
        }
        return new Quote(plan, option, true, Text.rupees(instalment.group(1) + instalment.group(2)),
                Text.rounding(instalment.group(2)),
                Integer.parseInt(terms.group(1)), policyTerm, header + " | " + details, riders());
    }

    /** The ticked add-ons, with the cover and premium their rows show. */
    private List<Quote.Rider> riders() {
        return card.locator("//div[contains(@class,'Addons-module__item')][.//input[@type='checkbox']]" + own).all().stream()
                .filter(item -> item.locator("input[type=checkbox]").isChecked())
                .map(item -> {
                    Locator cover = item.locator("[class*='coverAmountPreview']");
                    String shown = cover.count() == 0 ? "" : cover.innerText();
                    String name = Text.squash(item.locator("[class*='Addons-module__name']").innerText());
                    Locator price = item.locator("[class*='Addons-module__price']"); // ICICI Health Protect shows none
                    long premium = price.count() > 0 ? Text.rupees(price.innerText()) : premiumRise.getOrDefault(Text.key(name), 0L);
                    return new Quote.Rider(name, shown.isEmpty() ? 0 : Text.rupees(shown), Text.rounding(shown), premium);
                }).toList();
    }

    /** Sanchay-like cards: INVESTMENT (total and per year) and RETURNS instead of one premium. */
    private boolean isInvestment() {
        return card.locator("xpath=./div[1]").getByText("INVESTMENT").count() > 0;
    }

    public Locator biButton() {
        return card.locator("//button[normalize-space(.)='Benefit Illustration']" + own).first();
    }

    private long premium() {
        return Text.digits(card.locator("xpath=./div[1]//p[contains(@class,'main-value')]").first().innerText());
    }
}
