package com.turtlemint.life.pages;

import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.turtlemint.life.core.Text;
import com.turtlemint.life.data.TestCase;

/** "Customize your policy" on the left of the quotes page. */
public final class QuoteFilters {
    private final Page page;
    private final ResultsPage results;

    public QuoteFilters(Page page, ResultsPage results) {
        this.page = page;
        this.results = results;
    }

    /** Applies only the columns filled in the sheet, then shows just the insurer under test. */
    public void apply(TestCase data, String productCode) {
        type("Sum Assured", data.has("Result_SumAssured") ? String.valueOf(Text.cover(data.get("Result_SumAssured"))) : "");
        coverUpto(data.get("CoverUptoAge"));
        type("Pay For (Years)", data.get("PayForYears"));
        if (data.isTerm()) { // for the other categories it is part of the profile
            pick("Payment Frequency", data.get("PaymentFrequency"));
        }
        pick("Payout Mode", data.get("PayoutMode"));
        pick("Income Term", data.get("IncomeTerm"));
        pick("Income Frequency", data.get("IncomeFrequency"));
        pick("Assumed Returns Percentage", data.get("AssumedReturns"));
        pick("Return of Premium", data.get("ReturnOfPremium"));
        if (!results.showsOnly(productCode)) {
            pick("Insurers", data.insurer().name());
        }
    }

    private void coverUpto(String age) {
        if (!Text.same(age, "Whole Life Cover")) {
            type("Cover Upto Age", age);
            return;
        }
        Locator facet = facet("Cover Upto Age");
        facet.locator("input").click();
        facet.locator("//button[normalize-space(.)='Whole Life Cover']").click();
        results.waitUntilSettled();
    }

    private Locator facet(String label) {
        Locator facet = page.locator("//div[contains(@class,'ResultFilter-module__facet--')][p[normalize-space(.)=" + Text.xpath(label) + "]]");
        if (facet.count() == 0) {
            throw new AssertionError("'" + label + "' is not offered on this quotes page: leave its column empty. Offered: "
                    + page.locator("[class*='ResultFilter-module__facet-label']").allInnerTexts());
        }
        return facet;
    }

    private void type(String label, String fromSheet) {
        if (fromSheet.isEmpty()) {
            return;
        }
        String value = String.valueOf(Text.digits(fromSheet)); // "10 years" is typed as 10
        Locator input = facet(label).locator("input");
        if (Text.digits(input.inputValue()) == Long.parseLong(value)) {
            return;
        }
        input.fill(value);
        input.press("Enter");
        input.blur();
        results.waitUntilSettled();
        if (Text.digits(input.inputValue()) != Long.parseLong(value)) {
            throw new AssertionError(label + " shows '" + input.inputValue() + "' after entering " + value + " (not allowed for this profile?)");
        }
    }

    private void pick(String label, String value) {
        if (value.isEmpty()) {
            return;
        }
        Locator facet = facet(label);
        Locator header = facet.locator("[role=button]").first();
        if (Text.same(header.innerText(), value)) {
            return;
        }
        header.click();
        Locator row = facet.locator("//label/parent::div[span[" + Text.xpathSame(".", value) + "]]/label");
        facet.locator("label").first().waitFor();
        if (row.count() == 0) {
            throw new AssertionError(label + " has no '" + value + "'. Choices: " + Text.squash(facet.innerText()));
        }
        row.click();
        results.waitUntilSettled();
        // Radio lists fold after a choice and show it in the header; the insurer checkboxes may stay open.
        boolean open = row.count() > 0;
        boolean chosen = open ? row.locator("input").isChecked() : Text.same(header.innerText(), value);
        if (!chosen) {
            throw new AssertionError(label + " did not change to '" + value + "', it shows '" + Text.squash(header.innerText()) + "'");
        }
        if (open) {
            header.click();
        }
    }
}
