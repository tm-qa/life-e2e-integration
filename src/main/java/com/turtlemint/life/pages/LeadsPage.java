package com.turtlemint.life.pages;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.Response;
import com.microsoft.playwright.TimeoutError;
import com.turtlemint.life.core.Text;
import com.turtlemint.life.core.Waits;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/**
 * Turtlemint Pro dashboard, Leads tab: the case's lead is found by its order id (the leads service calls it
 * requestId), opened (Lead Details) and continued with View Quotes. The list also holds real customers' leads:
 * only the lead with this case's order id is ever clicked.
 */
public final class LeadsPage {
    private static final int LIST_TRIES = 4;
    private static final int PAGES = 3;

    private final Page page;
    private final String dashboardUrl;
    private final List<String> failedTries = new ArrayList<>();

    /** The lead as the leads service gives it. */
    public record Lead(String leadId, String orderId, String name, String vertical, String stage, long premium, int position) {
    }

    public LeadsPage(Page page, String dashboardUrl) {
        this.page = page;
        this.dashboardUrl = dashboardUrl;
    }

    /** What the leads service answered in tries that failed (it sometimes answers 504 after 30 s). */
    public List<String> failedTries() {
        return List.copyOf(failedTries);
    }

    /** Opens the Leads list and finds the lead of this order (newest leads first, up to 3 pages of 10). */
    public Lead find(String orderId) {
        List<JsonNode> seen = new ArrayList<>();
        JsonNode leads = firstPage();
        for (int pageNo = 1; pageNo <= PAGES; pageNo++) {
            for (JsonNode lead : leads) {
                if (orderId.equals(lead.path("requestId").asText())) {
                    return new Lead(lead.path("leadId").asText(), orderId, lead.path("customerName").asText(),
                            lead.path("vertical").asText(), lead.path("leadStage").asText(),
                            Math.round(lead.path("premiumDouble").asDouble(Text.digits(lead.path("premium").asText()))), seen.size());
                }
                seen.add(lead);
            }
            if (pageNo == PAGES || leads.size() == 0) {
                break;
            }
            leads = nextPage();
        }
        throw new AssertionError("Order " + orderId + " is not among the newest " + seen.size() + " leads");
    }

    /** The lead's card on the list: the n-th card, which must show the lead's name. */
    public Locator card(Lead lead) {
        Locator card = page.locator(".leadCard").nth(lead.position());
        card.scrollIntoViewIfNeeded();
        String shown = Text.squash(card.innerText());
        boolean premiumShown = lead.premium() == 0 || shown.replace(",", "").contains(String.valueOf(lead.premium()));
        if (!Text.key(shown).contains(Text.key(lead.name())) || !premiumShown) {
            throw new AssertionError("Lead card " + (lead.position() + 1) + " shows '" + shown + "', not " + lead.name());
        }
        return card;
    }

    /** Clicks the card and waits for Lead Details; returns its text. */
    public String openDetails(Locator card) {
        card.click();
        page.getByText("Lead Details").first().waitFor();
        Locator viewQuotes = viewQuotesButton();
        viewQuotes.waitFor();
        Waits.wholePageLoaded(page);
        return Text.squash(page.locator("body").innerText());
    }

    public Locator viewQuotesButton() {
        return page.locator("//*[self::button or self::a or @role='button'][normalize-space(.)='View Quotes']").first();
    }

    /** View Quotes; returns the page it opened (this tab or a new one). */
    public Page viewQuotes() {
        int tabs = page.context().pages().size();
        String before = page.url();
        viewQuotesButton().click();
        page.waitForCondition(() -> page.context().pages().size() > tabs || !page.url().equals(before),
                new Page.WaitForConditionOptions().setTimeout(30_000));
        Page opened = page.context().pages().size() > tabs ? page.context().pages().get(page.context().pages().size() - 1) : page;
        opened.waitForURL("**/life-insurance/**", new Page.WaitForURLOptions().setTimeout(60_000));
        return opened;
    }

    /** The dashboard asks the leads service for 10 leads; it sometimes answers 504 after 30 s, so the page is reloaded. */
    private JsonNode firstPage() {
        for (int attempt = 1; attempt <= LIST_TRIES; attempt++) {
            try {
                Response response = page.waitForResponse(r -> r.url().contains("/api/leads/getLeads"),
                        new Page.WaitForResponseOptions().setTimeout(70_000),
                        () -> {
                            if (page.url().startsWith(dashboardUrl)) {
                                page.reload();
                            } else {
                                page.navigate(dashboardUrl);
                            }
                        });
                if (response.status() == 200) {
                    JsonNode leads = data(response);
                    page.locator(".leadCard").first().waitFor();
                    return leads;
                }
                failedTries.add("HTTP " + response.status());
            } catch (TimeoutError e) {
                failedTries.add("no answer in 70s");
            }
        }
        throw new AssertionError("The Leads list did not load in " + LIST_TRIES + " tries: " + failedTries);
    }

    /** Scrolling to the end of the list loads the next 10. */
    private JsonNode nextPage() {
        try {
            Response response = page.waitForResponse(r -> r.url().contains("/api/leads/getLeads") && !r.url().contains("skip=0"),
                    new Page.WaitForResponseOptions().setTimeout(40_000),
                    () -> page.locator(".leadCard").last().scrollIntoViewIfNeeded());
            return response.status() == 200 ? data(response) : new ObjectMapper().createArrayNode();
        } catch (TimeoutError e) {
            return new ObjectMapper().createArrayNode();
        }
    }

    private static JsonNode data(Response response) {
        try {
            return new ObjectMapper().readTree(response.text()).path("data");
        } catch (IOException e) {
            throw new AssertionError("The leads service answered something unreadable: " + e.getMessage());
        }
    }
}
