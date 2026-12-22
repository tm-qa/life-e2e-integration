package com.turtlemint.life.pages;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.Response;
import com.microsoft.playwright.TimeoutError;
import com.turtlemint.life.core.Text;
import com.turtlemint.life.core.Waits;
import com.turtlemint.life.data.Insurer;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/** Life home -> Top Selling Plans -> View Details -> Get Quotes -> "What are you looking for?". */
public final class TopPlansPage {
    private final Page page;
    private boolean categoryAsked;

    public TopPlansPage(Page page) {
        this.page = page;
    }

    private Locator planCard;

    /** Opens Top Selling Plans, finds this insurer's plan and returns its product code, by which the quotes page knows it. */
    public String openTopPlans(String lifeHomeUrl, Insurer insurer, String planName) {
        page.navigate(lifeHomeUrl);
        Response response = page.waitForResponse(r -> r.url().contains("/product-variants") && r.url().contains("top-plans"),
                () -> page.locator("//p[contains(@class,'cardTitle')][normalize-space(.)='Top Selling Plans']").click());
        page.waitForURL("**/seemore**");
        // Asked again instead of reading this response: the browser drops its body when the page changes meanwhile.
        JsonNode plan = find(page.request().get(response.url()).text(), insurer, planName);
        planCard = page.locator("//div[contains(@class,'planCard')][.//div[contains(@class,'planName')][normalize-space(.)="
                + Text.xpath(plan.path("name").asText()) + "]]").first();
        planCard.waitFor();
        Waits.wholePageLoaded(page);
        return plan.path("productId").asText();
    }

    /** The plan card's Share (it opens WhatsApp straight away). */
    public Locator shareButton() {
        return planCard.locator("xpath=.//button[contains(normalize-space(.),'Share')]").first();
    }

    /** View Details of the plan found by {@link #openTopPlans}. */
    public void openDetails(String productCode) {
        planCard.locator("xpath=.//a[normalize-space(.)='View Details']").click();
        page.waitForURL("**/product-details/" + productCode);
        page.locator("//*[normalize-space(text())='Get Quotes']").first().waitFor();
        Waits.wholePageLoaded(page);
    }

    /** The name may be "Sanchay Plus", the card's "HDFC Life Sanchay Plus", or the product code. */
    private static JsonNode find(String json, Insurer insurer, String planName) {
        List<String> names = new ArrayList<>();
        try {
            for (JsonNode plan : new ObjectMapper().readTree(json).path("data")) {
                if (!plan.path("insurerCode").asText().equals(insurer.name())) {
                    continue;
                }
                for (String field : List.of("productName", "name", "productId")) {
                    if (Text.same(plan.path(field).asText(), planName)) {
                        return plan;
                    }
                }
                names.add(plan.path("productName").asText());
            }
        } catch (IOException e) {
            throw new AssertionError("Top plans list is not readable: " + e.getMessage());
        }
        throw new AssertionError(insurer + " has no plan '" + planName + "' in Top Selling Plans. Its plans: " + names);
    }

    /**
     * Get Quotes; plans sold under several categories then ask for one, others go straight to their profile.
     * The category is only chosen here, {@link #leaveCategory} goes on: in between it can be photographed.
     */
    public void getQuotes(String category) {
        page.locator("//*[normalize-space(text())='Get Quotes']").first().click();
        page.waitForURL("**/profile/**");
        page.locator("[class*='slideHeader']").first().waitFor();
        Waits.wholePageLoaded(page);
        categoryAsked = page.url().contains("selectCategory"); // remembered: choosing one already changes the address
        if (!categoryAsked) {
            return;
        }
        Locator options = page.locator("//div[contains(@class,'slideWrapper')]//label/span[normalize-space(.)!='']");
        options.first().waitFor();
        Locator wanted = page.locator("//div[contains(@class,'slideWrapper')]//label[span[" + Text.xpathSame(".", category) + "]]");
        if (category.isEmpty() || wanted.count() == 0) {
            throw new AssertionError("Category '" + category + "' is not offered for this plan. Categories: " + options.allInnerTexts());
        }
        wanted.click();
    }

    public void leaveCategory() {
        if (categoryAsked) {
            // Wait for the next heading and press Next again if needed.
            Locator question = page.locator("[class*='slideHeader']").first();
            String asked = question.innerText();
            for (int attempt = 1; attempt <= 3; attempt++) {
                page.locator("//button[normalize-space(.)='Next']").click();
                try {
                    page.waitForCondition(() -> question.count() > 0 && !question.innerText().equals(asked),
                            new Page.WaitForConditionOptions().setTimeout(7_000));
                    return;
                } catch (TimeoutError e) {
                    // still the same question
                }
            }
            throw new AssertionError("The site does not go on after '" + asked + "'");
        }
    }
}
