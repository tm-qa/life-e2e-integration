package com.turtlemint.life.pages;

import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.turtlemint.life.bi.BiVerifier.Check;
import com.turtlemint.life.bi.BiVerifier.Result;
import com.turtlemint.life.core.Text;
import com.turtlemint.life.core.Waits;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Quotes page "Activity Points :" toggle (next to Sort By): on, each plan card shows e.g. "9.2K Activity Points", or "NA" with an
 * ⓘ when the plan has no points (Bajaj isecure II); off, none.
 */
public final class ActivityPoints {
    private static final Pattern BADGE = Pattern.compile("([0-9][0-9.,]*\\s*[KkLl]?)\\s*Activity Points");
    private static final String WHERE = "quotes page";
    /** The badge under the plan name: the coin picture with the points, or with "NA". */
    private static final String BADGE_XPATH = ".//span[img][contains(normalize-space(.),'Activity Points') or normalize-space(.)='NA']";

    private final Page page;
    private final String productCode;

    public ActivityPoints(Page page, String productCode) {
        this.page = page;
        this.productCode = productCode;
    }

    /** The switch whose label says Activity Points. */
    private Locator toggle() {
        return page.locator("//button[@role='switch'][ancestor::*[position() <= 2][contains(normalize-space(.),'Activity Points')]]").first();
    }

    public boolean isOn() {
        return "true".equals(toggle().getAttribute("aria-checked"));
    }

    /** Switches it on or off and waits until the cards follow. */
    public void toggle(boolean on) {
        if (isOn() != on) {
            toggle().click();
        }
        page.waitForCondition(() -> isOn() == on);
        page.waitForCondition(() -> (badges() > 0) == on, new Page.WaitForConditionOptions().setTimeout(15_000));
        Waits.wholePageLoaded(page);
    }

    /** on: the toggle is on and this plan's card shows its points; off: it is off and no card shows any. */
    public Check check(boolean on) {
        toggle().waitFor();
        boolean switchOn = isOn();
        String card = Text.squash(planCard().innerText());
        Matcher badge = BADGE.matcher(card);
        int everywhere = badges();
        String state = on ? "on" : "off";
        if (switchOn != on) {
            return new Check("Activity Points " + state, "toggle " + state, "toggle " + (switchOn ? "on" : "off"), Result.FAIL, WHERE);
        }
        Locator cardBadge = planCard().locator("xpath=" + BADGE_XPATH);
        if (on) {
            if (badge.find()) {
                return new Check("Activity Points on", "the plan shows its points", badge.group(), Result.PASS, WHERE);
            }
            if (cardBadge.count() > 0) { // "NA": shown, but the plan has no points
                return new Check("Activity Points on", "the plan shows its points", "NA" + why(cardBadge.first()), Result.WARN, WHERE);
            }
            return new Check("Activity Points on", "the plan shows its points", "no Activity Points on the plan's card", Result.FAIL, WHERE);
        }
        return cardBadge.count() == 0 && everywhere == 0
                ? new Check("Activity Points off", "no points shown", "hidden on every plan", Result.PASS, WHERE)
                : new Check("Activity Points off", "no points shown", "still shown: " + (badge.find(0) ? badge.group() : everywhere + " cards"), Result.FAIL, WHERE);
    }

    /** The ⓘ next to "NA" explains it on hover; "" when it shows nothing. */
    private String why(Locator badge) {
        try {
            Locator icon = badge.locator(".anticon");
            if (icon.count() == 0) {
                return "";
            }
            icon.first().hover();
            Locator tip = page.locator(".ant-tooltip:not(.ant-tooltip-hidden) .ant-tooltip-inner, .ant-popover:not(.ant-popover-hidden) .ant-popover-inner");
            String text = Waits.appears(tip.first(), 3_000) ? Text.squash(tip.first().innerText()) : "";
            page.mouse().move(0, 0);
            return text.isEmpty() ? " (no points for this plan)" : " (ⓘ: " + text + ")";
        } catch (RuntimeException e) {
            return " (no points for this plan)";
        }
    }

    private Locator planCard() {
        return page.locator("//div[contains(@class,'ResultCard-module__card--')][not(ancestor::div[contains(@class,'ResultCard-module__card--')])]"
                + "[.//button[@id=" + Text.xpath("listItem-" + productCode + "-viewDetails") + "]]").first();
    }

    /** Cards showing points (or "NA") anywhere on the page. */
    private int badges() {
        return page.locator("xpath=//div[contains(@class,'ResultCard-module__card--')]" + BADGE_XPATH.substring(1)).count();
    }
}
