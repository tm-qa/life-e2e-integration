package com.turtlemint.life.pages;

import com.microsoft.playwright.Download;
import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.Response;
import com.microsoft.playwright.TimeoutError;
import com.microsoft.playwright.options.WaitForSelectorState;
import com.turtlemint.life.core.Waits;

import javax.imageio.ImageIO;
import java.awt.Rectangle;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/** "Benefit Illustration" popup: waits for the BI on the screen, then downloads the Official B.I. and, for investment plans, the Benefit Timeline. */
public final class BiDialog {
    private static final int SPINNER_GRACE_MS = 5_000;
    private static final int VIEWER_TOOLBAR_PX = 60;
    private static final String OFFICIAL = "Official B. I.";

    private final Page page;
    private final int timeoutMs;
    private final List<String> failedTries = new ArrayList<>();

    public BiDialog(Page page, int timeoutSeconds) {
        this.page = page;
        this.timeoutMs = timeoutSeconds * 1000;
    }

    /**
     * Opens the popup and waits until the BI can be read on the screen. The BI service sometimes fails and works a
     * moment later, so the popup is closed and opened again up to maxTries.
     */
    public void open(Locator biButton, int maxTries) {
        while (!generated(biButton)) {
            if (failedTries.size() >= maxTries) {
                throw new AssertionError("BI did not load on the screen in " + maxTries + " tries, the popup keeps loading: " + failedTries);
            }
            close();
        }
        waitUntilDrawn();
    }

    public void close() {
        Locator popup = page.locator(".ant-modal-content:has-text('Benefit Illustration')");
        if (popup.count() > 0 && popup.first().isVisible()) {
            popup.locator(".ant-modal-close").click();
            popup.waitFor(new Locator.WaitForOptions().setState(WaitForSelectorState.HIDDEN));
        }
    }

    /** Only after {@link #open}: the BI is on the screen. */
    public Path download(Path folder) {
        return save(downloadButton(OFFICIAL), folder, "Official BI - ");
    }

    /** The Official B.I.'s Share: it opens WhatsApp with a link to the BI. */
    public Locator shareButton() {
        return section(OFFICIAL).locator("//button[normalize-space(.)='Share']");
    }

    /** The viewer is Chrome's own, so its text is not in the page: look at the picture until a printed page is there. */
    private void waitUntilDrawn() {
        if (!Waits.appears(section(OFFICIAL).locator("iframe"), timeoutMs)) {
            throw new AssertionError("The popup offers Download but shows no BI on the screen");
        }
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (!showsPrintedPage()) {
            if (System.currentTimeMillis() > deadline) {
                throw new AssertionError("The BI viewer stays blank for " + timeoutMs / 1000 + "s");
            }
            page.waitForTimeout(1_000);
        }
    }

    /**
     * Takes the viewer's part out of a picture of the page. It scrolls to the section's title, not to the viewer: that
     * would push the Download button half under the popup's edge, where a click on it does nothing.
     */
    private boolean showsPrintedPage() {
        downloadButton(OFFICIAL).click(new Locator.ClickOptions().setTrial(true)); // no click, only closes the support popup
        String[] box = section(OFFICIAL).evaluate("""
                section => {
                    section.scrollIntoView({block: 'start'});
                    const box = section.querySelector('iframe').getBoundingClientRect();
                    return [box.x, box.y, box.width, box.height, window.innerWidth].map(Math.round).join();
                }""").toString().split(",");
        try {
            BufferedImage screen = ImageIO.read(new ByteArrayInputStream(page.screenshot()));
            int scale = Math.max(1, Math.round(screen.getWidth() / Float.parseFloat(box[4]))); // 2 on a Retina screen
            Rectangle visible = new Rectangle(Integer.parseInt(box[0]) * scale, Integer.parseInt(box[1]) * scale,
                    Integer.parseInt(box[2]) * scale, Integer.parseInt(box[3]) * scale).intersection(new Rectangle(screen.getWidth(), screen.getHeight()));
            return !visible.isEmpty() && isPrintedPage(screen.getSubimage(visible.x, visible.y, visible.width, visible.height));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** Lines of text switch between light and dark many times; a blank page or an empty viewer only at its edges. */
    public static boolean isPrintedPage(BufferedImage image) {
        int linesWithText = 0;
        for (int y = VIEWER_TOOLBAR_PX; y < image.getHeight(); y++) {
            int switches = 0;
            int last = -1;
            for (int x = image.getWidth() / 3; x < image.getWidth(); x++) { // the page previews are on the left
                int rgb = image.getRGB(x, y);
                int light = ((rgb >> 16 & 255) + (rgb >> 8 & 255) + (rgb & 255)) / 3;
                if (last < 0 || Math.abs(light - last) > 80) {
                    switches++;
                    last = light;
                }
            }
            if (switches >= 8) {
                linesWithText++;
            }
        }
        return linesWithText >= 20;
    }

    /** The timeline (a picture), or null when the popup has none ("No Benefit timeline data available"). */
    public Path downloadTimeline(Path folder) {
        Locator button = downloadButton("Benefit Timeline");
        return button.count() == 0 ? null : save(button, folder, "Timeline - ");
    }

    /** The popup's sections each have their own Download button. */
    private Locator section(String title) {
        return page.locator("//div[contains(@class,'ant-collapse-item')][.//span[normalize-space(.)='" + title + "']]");
    }

    private Locator downloadButton(String section) {
        return section(section).locator("//button[normalize-space(.)='Download']");
    }

    private Path save(Locator button, Path folder, String prefix) {
        Download download = page.waitForDownload(new Page.WaitForDownloadOptions().setTimeout(timeoutMs), button::click);
        Path file = folder.resolve(prefix + download.suggestedFilename());
        download.saveAs(file);
        return file;
    }

    /** What the BI service answered in each failed try; empty when the first one worked. */
    public List<String> failedTries() {
        return List.copyOf(failedTries);
    }

    private boolean generated(Locator biButton) {
        long start = System.currentTimeMillis();
        String answer;
        try {
            Response response = page.waitForResponse(r -> r.url().contains("/getBenefitIllustration"),
                    new Page.WaitForResponseOptions().setTimeout(timeoutMs), biButton::click);
            String body = response.text();
            answer = "HTTP " + response.status() + " " + body.substring(0, Math.min(300, body.length()));
        } catch (TimeoutError e) {
            answer = "no answer";
        }
        long seconds = (System.currentTimeMillis() - start) / 1000;
        // Without a file in the answer the popup only spins; a short wait is enough to be sure.
        if (Waits.appears(downloadButton(OFFICIAL), answer.contains("fileId") ? timeoutMs : SPINNER_GRACE_MS)) {
            return true;
        }
        failedTries.add(answer + " after " + seconds + "s");
        return false;
    }
}
