package com.turtlemint.life.core;

import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.TimeoutError;

/** Waiting for something that may not come, without an exception. */
public final class Waits {
    private Waits() {
    }

    public static boolean appears(Locator locator, double timeoutMs) {
        try {
            locator.waitFor(new Locator.WaitForOptions().setTimeout(timeoutMs));
            return true;
        } catch (TimeoutError e) {
            return false;
        }
    }

    /**
     * Before a full-page picture: waits until the loader is gone and the text no longer changes, then scrolls through the
     * page, because videos and pictures further down only load when they are reached.
     */
    public static void wholePageLoaded(Page page) {
        String text = "";
        for (int i = 0; i < 40; i++) { // 20 seconds at most
            String now = page.locator("body").innerText().strip();
            if (!now.isEmpty() && now.equals(text) && page.locator(".loader-svg").count() == 0) {
                break;
            }
            text = now;
            page.waitForTimeout(500);
        }
        page.evaluate("""
                async () => {
                    const pause = ms => new Promise(done => setTimeout(done, ms));
                    for (let y = 0; y < document.documentElement.scrollHeight; y += 500) {
                        window.scrollTo(0, y);
                        await pause(250);
                    }
                    for (let i = 0; i < 20 && [...document.images].some(image => !image.complete); i++) {
                        await pause(250);
                    }
                    window.scrollTo(0, 0);
                }""");
        page.waitForTimeout(page.locator("iframe").count() > 0 ? 2_000 : 300); // a video needs a moment to show its picture
    }
}
