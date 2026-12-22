package com.turtlemint.life.pages;

import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;

/** Turtlemint Pro login with mobile number and OTP, up to the opened Life vertical. */
public final class LoginPage {
    private final Page page;

    public LoginPage(Page page) {
        this.page = page;
    }

    /** Returns the page that shows the Life home (the site may open it in a new tab). */
    public Page loginAndOpenLife(String loginUrl, String mobile, String otp) {
        page.navigate(loginUrl);
        page.locator("input[name=mobileNumber]").fill(mobile);
        page.locator("button:has-text('GET OTP')").click();
        page.locator("input.OTPInput").pressSequentially(otp);
        page.locator("button:has-text('Verify OTP')").click();

        Locator sell = page.locator("//span[text()='Sell']").first();
        sell.waitFor(new Locator.WaitForOptions().setTimeout(45_000));
        // The dashboard shows a full-page backdrop for a moment after login.
        page.waitForCondition(() -> page.locator(".full-paage-backdrop:visible").count() == 0);
        sell.click();
        page.locator("//*[self::p or self::span or self::a][normalize-space(.)='Life Insurance']").first().click();

        page.waitForCondition(() -> lifePage() != null, new Page.WaitForConditionOptions().setTimeout(45_000));
        return lifePage();
    }

    private Page lifePage() {
        return page.context().pages().stream()
                .filter(p -> java.net.URI.create(p.url()).getPath() != null
                        && java.net.URI.create(p.url()).getPath().startsWith("/life-insurance/"))
                .findFirst().orElse(null);
    }
}
