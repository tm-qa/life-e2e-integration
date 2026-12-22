package com.turtlemint.life.pages;

import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.turtlemint.life.core.Text;
import com.turtlemint.life.core.Waits;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** "View Details" of a plan. Only looked at: "Request Issuance" is never clicked. */
public final class DetailsPage {
    private static final String TABS = "#details-page-tab .ant-tabs-tab";

    private final Page page;

    public DetailsPage(Page page) {
        this.page = page;
    }

    /** Waits until everything is loaded, also what only loads when it is scrolled to. Returns the premium box. */
    public Map<String, String> waitUntilLoaded(String planName) {
        page.waitForURL("**/details/**");
        Locator title = page.locator("[class*='DetailHeader-module__title--']").first();
        title.waitFor();
        if (!Text.same(title.innerText(), planName)) {
            throw new AssertionError("View Details opened '" + title.innerText() + "' instead of '" + planName + "'");
        }
        Locator total = page.locator("[class*='paymentSummary-module__value']").last();
        total.waitFor();
        Waits.wholePageLoaded(page);
        return premiumBox();
    }

    /** Names of the plan's other options (tabs), e.g. ROP beside Life. */
    public List<String> otherOptions() {
        return page.locator(TABS + ":not(.ant-tabs-tab-active)").allInnerTexts().stream().map(Text::squash).toList();
    }

    /** Opens the tab of another option and waits for it. Returns the premium box. */
    public Map<String, String> openOption(String name) {
        Locator tab = page.locator(TABS).filter(new Locator.FilterOptions().setHas(
                page.locator("//div[@role='tab'][normalize-space(.)=" + Text.xpath(name) + "]")));
        tab.click();
        page.locator(TABS + ".ant-tabs-tab-active").filter(new Locator.FilterOptions().setHas(
                page.locator("//div[@role='tab'][normalize-space(.)=" + Text.xpath(name) + "]"))).waitFor();
        Locator subtitle = page.locator("[class*='DetailHeader-module__titleWrapper']").first();
        page.waitForCondition(() -> Text.squash(subtitle.innerText()).endsWith(name));
        Waits.wholePageLoaded(page);
        return premiumBox();
    }

    /**
     * The plan's YouTube video ("Why you should buy ... plan"): there, with a real video id, the player loaded without
     * an error, and its picture not empty. Returns what was found; throws AssertionError with the reason otherwise.
     * Returns null when the page has no video.
     */
    public String video() {
        Locator frame = page.locator("iframe[src*='youtube']");
        if (frame.count() == 0) {
            return null;
        }
        String src = frame.first().getAttribute("src");
        if (!src.matches(".*/embed/[A-Za-z0-9_-]{11}([?#].*)?")) {
            throw new AssertionError("the video has no video id: " + src);
        }
        frame.first().scrollIntoViewIfNeeded();
        com.microsoft.playwright.FrameLocator player = page.frameLocator("iframe[src*='youtube']").first();
        if (!Waits.appears(player.locator("video").first(), 20_000)) {
            throw new AssertionError("the YouTube player did not load (" + src + ")");
        }
        Locator error = player.locator(".ytp-error:visible");
        if (error.count() > 0) {
            throw new AssertionError("YouTube shows an error: " + Text.squash(error.first().innerText()) + " (" + src + ")");
        }
        long colours = colours(frame.first().screenshot());
        if (colours < 50) {
            throw new AssertionError("the video box is empty (" + src + ")");
        }
        return src.replaceAll("[?#].*", "") + ", player loaded, picture shown";
    }

    private static long colours(byte[] png) {
        try {
            java.awt.image.BufferedImage image = javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(png));
            java.util.Set<Integer> seen = new java.util.HashSet<>();
            for (int y = 0; y < image.getHeight(); y += 4) {
                for (int x = 0; x < image.getWidth(); x += 4) {
                    seen.add(image.getRGB(x, y));
                }
            }
            return seen.size();
        } catch (java.io.IOException e) {
            throw new java.io.UncheckedIOException(e);
        }
    }

    /** "Share Plan" at the top: it opens the Share Plan page. */
    public Locator sharePlanButton() {
        return page.locator("#details-page-share-plan-btn");
    }

    /** "Download BI" in the Benefit Illustration section. */
    public Locator downloadBiButton() {
        return page.locator("#download-bi-btn");
    }

    /** Opens the "Downloads" list under the premium and returns its entries (Brochure...); each is a link to the file. */
    public List<String> openDownloadsMenu() {
        Locator entries = downloadsEntries();
        if (!Waits.appears(entries.first(), 1_000)) {
            page.locator("#download-toggle-btn").click();
        }
        entries.first().waitFor();
        return entries.all().stream().map(e -> Text.squash(e.locator("article").first().innerText())).toList();
    }

    /** Opens the list again if needed and clicks the entry. */
    public void clickDownloadsEntry(String entry) {
        if (!Waits.appears(downloadsEntries().first(), 1_000)) {
            page.locator("#download-toggle-btn").click();
        }
        downloadsEntries().filter(new Locator.FilterOptions().setHasText(entry)).first().click();
    }

    /** a#download-brochure-btn and the like, next to the toggle. */
    private Locator downloadsEntries() {
        return page.locator("#download-toggle-btn ~ a[id^='download-']");
    }

    /** Label -> value, from top to bottom. */
    private Map<String, String> premiumBox() {
        List<String> texts = page.locator("[class*='paymentSummary-module__label'], [class*='paymentSummary-module__value']").allInnerTexts();
        Map<String, String> box = new LinkedHashMap<>();
        for (int i = 0; i + 1 < texts.size(); i += 2) {
            box.put(Text.squash(texts.get(i)), Text.squash(texts.get(i + 1)));
        }
        return box;
    }
}
