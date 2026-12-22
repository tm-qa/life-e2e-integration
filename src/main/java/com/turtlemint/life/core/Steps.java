package com.turtlemint.life.core;

import com.microsoft.playwright.Page;
import io.qameta.allure.Allure;

import com.microsoft.playwright.Locator;

import javax.imageio.ImageIO;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.function.Supplier;
import java.util.stream.Collectors;

/**
 * Runs a case as named, numbered steps. Each step is logged with its duration and gets a screenshot; when one fails,
 * the error starts with the step's name and the page's HTML is saved next to the screenshots.
 */
public final class Steps {
    private final String caseId;
    private final Page page;
    private final Path folder;
    private static final String VIDEOS = "iframe[src*='youtube']";
    private int number;
    private boolean fullPage = true;
    /** The last picture kept, so a step that leaves the screen as it was does not repeat it. */
    private BufferedImage lastPicture;
    private String lastPictureStep;
    /** Why the running step takes no picture; null = it takes one. */
    private String noPicture;
    /**
     * Fewer changed pixels than this = the same screen. Measured: a repeated screen changes 0 to 603 pixels, while ticking an
     * add-on (premium, tick and points on a tall page) changes 3,286, and a form step tens of thousands.
     */
    private static final int SAME_SCREEN_PIXELS = 1_000;
    /** Did the running step keep a picture? */
    private boolean pictured;

    public Steps(String caseId, Page page, Path folder) {
        this.caseId = caseId;
        this.page = page;
        this.folder = folder;
    }

    public void run(String name, Runnable action) {
        get(name, () -> {
            action.run();
            return null;
        });
    }

    public <T> T get(String name, Supplier<T> action) {
        String step = ++number + " " + name;
        long start = System.currentTimeMillis();
        pictured = false;
        T result = Allure.step(step, () -> {
            try {
                T value = action.get();
                log("ok   " + step + " (" + (System.currentTimeMillis() - start) / 1000 + "s)");
                if (noPicture == null) {
                    screenshot(step, false);
                } else {
                    log("     no picture: " + noPicture);
                }
                return value;
            } catch (RuntimeException | AssertionError e) {
                String reason = "Step '" + step + "': " + shortMessage(e);
                log("FAIL " + reason + "\n     page: " + page.url());
                screenshot(step + " - FAILED", true);
                saveHtml(step + " - FAILED");
                throw new AssertionError(reason, e);
            }
        });
        if (!pictured) {
            leaveOutIfEmpty(step);
        }
        return result;
    }

    /**
     * A step without a picture, check table or sub-step shows nothing new, so the report leaves it out (the log keeps it).
     * Steps with their checks stay.
     */
    private static void leaveOutIfEmpty(String step) {
        var allure = Allure.getLifecycle();
        java.util.function.Predicate<io.qameta.allure.model.StepResult> empty = s -> s.getName().equals(step)
                && s.getStatus() == io.qameta.allure.model.Status.PASSED
                && s.getAttachments().isEmpty() && s.getSteps().isEmpty() && s.getParameters().isEmpty();
        var parent = allure.getCurrentTestCaseOrStep();
        if (parent.isEmpty()) {
            return;
        }
        if (parent.equals(allure.getCurrentTestCase())) {
            allure.updateTestCase(parent.get(), test -> test.getSteps().removeIf(empty));
        } else {
            allure.updateStep(parent.get(), outer -> outer.getSteps().removeIf(empty));
        }
    }

    /** A step whose screen is already in the report: it runs and is checked as usual, without a picture. */
    public void runWithoutPicture(String name, String why, Runnable action) {
        noPicture = why;
        try {
            run(name, action);
        } finally {
            noPicture = null;
        }
    }

    /** Every screenshot shows the whole page, except here: a popup is photographed as it is on the screen. */
    public <T> T getOnScreen(String name, Supplier<T> action) {
        fullPage = false;
        try {
            return get(name, action);
        } finally {
            fullPage = true;
        }
    }

    public void runOnScreen(String name, Runnable action) {
        getOnScreen(name, () -> {
            action.run();
            return null;
        });
    }

    public void log(String message) {
        System.out.println("[" + caseId + "] " + message);
    }

    /** The message without Playwright's own stack trace. */
    static String shortMessage(Throwable e) {
        return String.valueOf(e.getMessage()).lines()
                .filter(line -> !line.matches("\\s*(at .*|Error \\{|\\}|name='.*|stack='.*|Call log:)?"))
                .limit(12).collect(Collectors.joining("\n"));
    }

    private void screenshot(String name, boolean always) {
        try {
            if (fullPage) { // the site's fixed header would otherwise lie across the middle of the picture
                page.evaluate("() => window.scrollTo(0, 0)");
                page.waitForTimeout(300);
            }
            byte[] image = page.screenshot(new Page.ScreenshotOptions().setFullPage(fullPage));
            if (fullPage) {
                image = withVideos(image);
            }
            BufferedImage picture = ImageIO.read(new ByteArrayInputStream(image));
            if (!always && sameScreen(lastPicture, picture)) {
                log("     no picture: same screen as step " + lastPictureStep);
                return;
            }
            lastPicture = picture;
            lastPictureStep = name;
            pictured = true;
            Files.write(folder.resolve(fileName(name) + ".png"), image);
            Allure.addAttachment(name, "image/png", new ByteArrayInputStream(image), ".png");
        } catch (RuntimeException | IOException e) {
            log("no screenshot of '" + name + "': " + shortMessage(e));
        }
    }

    /**
     * In a visible Chrome a full-page picture leaves a YouTube video as an empty box (Chrome does not draw it there), while
     * a picture of the video alone shows it. So each video is photographed on its own and put in its place.
     */
    private byte[] withVideos(byte[] fullPageImage) throws IOException {
        List<Locator> videos = page.locator(VIDEOS).all().stream().filter(Locator::isVisible).toList();
        if (videos.isEmpty()) {
            return fullPageImage;
        }
        BufferedImage picture = ImageIO.read(new ByteArrayInputStream(fullPageImage));
        double scale = ((Number) page.evaluate("() => window.devicePixelRatio")).doubleValue();
        Graphics2D pen = picture.createGraphics();
        for (Locator video : videos) {
            try {
                byte[] alone = video.screenshot();
                String[] box = video.evaluate("e => { const r = e.getBoundingClientRect();"
                        + " return [r.x + window.scrollX, r.y + window.scrollY, r.width, r.height].join(); }").toString().split(",");
                pen.drawImage(ImageIO.read(new ByteArrayInputStream(alone)),
                        (int) Math.round(Double.parseDouble(box[0]) * scale), (int) Math.round(Double.parseDouble(box[1]) * scale),
                        (int) Math.round(Double.parseDouble(box[2]) * scale), (int) Math.round(Double.parseDouble(box[3]) * scale), null);
            } catch (RuntimeException e) {
                log("video not put in the picture: " + shortMessage(e));
            }
        }
        pen.dispose();
        page.evaluate("() => window.scrollTo(0, 0)");
        ByteArrayOutputStream png = new ByteArrayOutputStream();
        ImageIO.write(picture, "png", png);
        return png.toByteArray();
    }

    /** True when two pictures are the same size and almost no pixel differs (every second pixel in each direction is compared). */
    static boolean sameScreen(BufferedImage a, BufferedImage b) {
        if (a == null || b == null || a.getWidth() != b.getWidth() || a.getHeight() != b.getHeight()) {
            return false;
        }
        long changed = 0;
        for (int y = 0; y < a.getHeight(); y += 2) {
            for (int x = 0; x < a.getWidth(); x += 2) {
                int p = a.getRGB(x, y);
                int q = b.getRGB(x, y);
                int most = Math.max(Math.abs((p >> 16 & 255) - (q >> 16 & 255)),
                        Math.max(Math.abs((p >> 8 & 255) - (q >> 8 & 255)), Math.abs((p & 255) - (q & 255))));
                if (most > 48) { // fainter shifts are the BI viewer redrawing, not a change on the screen
                    changed++;
                }
            }
        }
        return changed * 4 < SAME_SCREEN_PIXELS;
    }

    private void saveHtml(String name) {
        try {
            Files.writeString(folder.resolve(fileName(name) + ".html"), page.content());
        } catch (IOException | RuntimeException e) {
            log("no HTML of '" + name + "': " + shortMessage(e));
        }
    }

    private static String fileName(String name) {
        return name.replaceAll("[^A-Za-z0-9 _-]", "_");
    }
}
