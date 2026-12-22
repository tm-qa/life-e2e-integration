package com.turtlemint.life.pages;

import com.microsoft.playwright.APIResponse;
import com.microsoft.playwright.Download;
import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.options.RequestOptions;
import com.turtlemint.life.core.Text;
import com.turtlemint.life.core.Waits;
import io.qameta.allure.Allure;
import io.qameta.allure.model.Status;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Share and Download buttons, tested only for the pages named in the sheet's Share column:
 * WhatsApp (a WhatsApp tab opens with a message that has a link; the tab is closed again, nothing is sent),
 * Copy Link (a link is copied), Download (a file that is not empty is saved). A link to a Turtlemint file must open
 * that file. Each button is one check: one that does not work is noted and the others are still tried.
 */
public final class ShareButtons {
    private static final int WAIT_MS = 30_000;
    private static final Pattern LINK = Pattern.compile("https?://\\S+");
    private static final String SHARE_PLAN_ITEMS = "[id^='share-page-item-']";

    private final Page page;
    private final Path folder;
    private final List<String> lines = new ArrayList<>();
    private final List<String> problems = new ArrayList<>();
    private int problemsShown;

    public ShareButtons(Page page, Path folder) {
        this.page = page;
        this.folder = folder;
    }

    /** "ok   where: what it showed" or "FAIL where: why", in the order they were tried. */
    public List<String> lines() {
        return List.copyOf(lines);
    }

    /** Throws the problems found since the last call, so the step that found them fails (the journey goes on). */
    public void failIfBroken() {
        List<String> found = problems.subList(problemsShown, problems.size());
        problemsShown = problems.size();
        if (!found.isEmpty()) {
            throw new AssertionError("Share not working: " + String.join("; ", found));
        }
    }

    // ------------------------------------------------------------------ one button

    /** WhatsApp: a tab (or this tab) opens web.whatsapp.com with a message; the message must have a link. */
    public void whatsApp(String where, Runnable click) {
        check(where + " - WhatsApp", () -> {
            return whatsAppShown(whatsAppMessage(click));
        });
    }

    /** The message must have a link, and a Turtlemint link must open its file. */
    private String whatsAppShown(String message) {
        Matcher link = LINK.matcher(message);
        if (!link.find()) {
            throw new AssertionError("the WhatsApp message has no link: " + message);
        }
        return "message '" + shorten(message, 90) + "'" + opens(link.group());
    }

    /** Copy Link: the clipboard then holds a link. */
    public void copyLink(String where, Runnable click) {
        check(where + " - Copy Link", () -> {
            page.evaluate("() => navigator.clipboard.writeText('')");
            click.run();
            String copied = "";
            long deadline = System.currentTimeMillis() + 10_000;
            while (!LINK.matcher(copied).find() && System.currentTimeMillis() < deadline) {
                page.waitForTimeout(500);
                copied = String.valueOf(page.evaluate("() => navigator.clipboard.readText()"));
            }
            String link = copied.strip();
            if (!link.matches("https?://.*")) {
                throw new AssertionError("no link was copied" + (link.isEmpty() ? "" : ", the clipboard has: " + shorten(link, 120)));
            }
            // A link with spaces is fine: Chrome and WhatsApp both open it (checked by hand); %20 lets it be fetched here.
            return "copied " + shorten(link, 90) + opens(link.replaceAll("\\s", "%20"));
        });
    }

    /** Download: a file is saved and is not empty. It is kept in the case's folder and attached to the report. */
    public void download(String where, Runnable click) {
        check(where + " - Download", () -> describe(save(where, click)));
    }

    /** Downloads a file and returns where it was saved (also attached to the report); fails when nothing comes. */
    public Path downloadFile(String where, Runnable click) {
        Download download = page.waitForDownload(new Page.WaitForDownloadOptions().setTimeout(WAIT_MS), click);
        return keep(where, download);
    }

    /** A menu entry or button that either downloads a file or opens it in a new tab. */
    public void downloadOrOpen(String where, Runnable click) {
        check(where, () -> {
            Set<Page> before = new HashSet<>(page.context().pages());
            List<Download> downloads = new ArrayList<>();
            java.util.function.Consumer<Download> listener = downloads::add;
            page.onDownload(listener);
            try {
                click.run();
                long deadline = System.currentTimeMillis() + WAIT_MS;
                while (System.currentTimeMillis() < deadline) {
                    if (!downloads.isEmpty()) {
                        return describe(keep(where, downloads.get(0)));
                    }
                    for (Page tab : page.context().pages()) {
                        if (!before.contains(tab) && !tab.url().equals("about:blank")) {
                            tab.waitForLoadState();
                            String url = tab.url();
                            tab.close();
                            return "opened in a new tab: " + shorten(url, 90) + opens(url);
                        }
                    }
                    page.waitForTimeout(500);
                }
                throw new AssertionError("nothing was downloaded or opened in " + WAIT_MS / 1000 + "s");
            } finally {
                page.offDownload(listener);
            }
        });
    }

    // ------------------------------------------------------------------ the Share Plan page

    /**
     * The Share Plan page that a quote card's or View Details' "Share Plan" opens. Returns its documents
     * (One Pager, Brochure, Benefit Illustration...). Fails when the page does not load.
     */
    public List<String> openSharePlan(Runnable click) {
        click.run();
        page.waitForURL("**/share-plan/**", new Page.WaitForURLOptions().setTimeout(WAIT_MS));
        Locator items = page.locator(SHARE_PLAN_ITEMS);
        Locator error = page.getByText("Unable to load the Share Plan page");
        try {
            page.waitForCondition(() -> items.count() > 0 || error.count() > 0, new Page.WaitForConditionOptions().setTimeout(60_000));
        } catch (com.microsoft.playwright.TimeoutError e) {
            throw new AssertionError("Share Plan page did not load: after 60s it still shows only the loading circle"
                    + " (no documents, no error message)");
        }
        if (error.count() > 0) {
            throw new AssertionError("Share Plan page: " + Text.squash(error.first().innerText()));
        }
        return items.allInnerTexts().stream().map(Text::squash).toList();
    }

    /** Shows one document of the Share Plan page, then tries its WhatsApp, Copy Link and Download. */
    public void sharePlanDocument(String where, String document) {
        String name = where + " - " + document;
        check(name + " - shown", () -> {
            page.locator(SHARE_PLAN_ITEMS).filter(new Locator.FilterOptions().setHasText(document)).first().click();
            Locator viewer = page.locator("main iframe").first();
            page.waitForCondition(() -> !String.valueOf(viewer.getAttribute("src")).isBlank() && !"null".equals(viewer.getAttribute("src")),
                    new Page.WaitForConditionOptions().setTimeout(WAIT_MS));
            String src = viewer.getAttribute("src");
            waitUntilDrawn(viewer);
            return "in the viewer" + (src.startsWith("http") ? ": " + shorten(src, 90) : "");
        });
        whatsApp(name, () -> page.locator("#WhatsApp-action-id").click());
        copyLink(name, () -> page.locator("#CopyLink-action-id").click());
        downloadOrOpen(name + " - Download", () -> page.locator("#Download-action-id").click());
    }

    // ------------------------------------------------------------------ helpers

    /** Each check is a line here and in the report: green ok, red FAIL. */
    private void check(String where, Supplier<String> action) {
        try {
            String shown = action.get();
            line("ok  ", where + (shown.isEmpty() ? "" : ": " + shown), Status.PASSED);
        } catch (RuntimeException | AssertionError e) {
            String why = reason(e);
            line("FAIL", where + ": " + why, Status.FAILED);
            problems.add(where + ": " + why);
        } finally {
            closeOtherTabs();
        }
    }

    /** The first line that says something: Playwright's errors start with "Error {" and have message='...'. */
    private static String reason(Throwable e) {
        return String.valueOf(e.getMessage()).lines().map(String::strip)
                .map(line -> line.replaceFirst("^message='", "").replaceFirst("'$", ""))
                .filter(line -> !line.isEmpty() && !line.startsWith("Error {") && !line.startsWith("name=") && !line.startsWith("stack="))
                .findFirst().orElse(e.getClass().getSimpleName());
    }

    private void line(String result, String text, Status status) {
        lines.add(result + " " + text);
        Allure.step(result + " " + text, status);
    }

    /** Clicks and returns the text of the WhatsApp message that opens. A WhatsApp tab is closed; this tab is brought back. */
    private String whatsAppMessage(Runnable click) {
        Set<Page> before = new HashSet<>(page.context().pages());
        String here = page.url();
        click.run();
        String url = whatsAppOpened(before, here, WAIT_MS);
        if (url == null) {
            throw new AssertionError("WhatsApp did not open in " + WAIT_MS / 1000 + "s");
        }
        return message(url);
    }

    /** The address of a WhatsApp tab (or this tab) opened since before, or null after waitMs. Closes it / comes back. */
    private String whatsAppOpened(Set<Page> before, String here, int waitMs) {
        long deadline = System.currentTimeMillis() + waitMs;
        while (System.currentTimeMillis() < deadline) {
            for (Page tab : page.context().pages()) {
                if (!before.contains(tab) && isWhatsApp(tab.url())) {
                    String url = tab.url();
                    tab.close();
                    return url;
                }
            }
            if (isWhatsApp(page.url())) {
                String url = page.url();
                page.navigate(here);
                return url;
            }
            page.waitForTimeout(500);
        }
        return null;
    }

    /**
     * A Share button that either opens WhatsApp straight away or shows a list of share options (WhatsApp, Copy Link,
     * Download; Email is left alone): each option shown is tried, opening the list again when needed.
     */
    public void shareAnyKind(String where, Runnable openShare) {
        Set<Page> before = new HashSet<>(page.context().pages());
        String here = page.url();
        openShare.run();
        String url = whatsAppOpened(before, here, 8_000);
        if (url != null) {
            check(where + " - WhatsApp", () -> whatsAppShown(message(url)));
            return;
        }
        Locator popup = page.locator(".ant-modal-content:visible, .ant-popover:visible, .ant-dropdown:visible, .ant-drawer-content:visible").last();
        List<String> options = new ArrayList<>();
        for (String option : List.of("WhatsApp", "Copy Link", "Download", "Email")) {
            if (popup.count() > 0 && popup.getByText(option, new Locator.GetByTextOptions().setExact(false)).count() > 0) {
                options.add(option);
            }
        }
        if (options.isEmpty()) {
            check(where, () -> {
                throw new AssertionError("Share opened neither WhatsApp nor a list of share options");
            });
            return;
        }
        lines.add("     " + where + " - options shown: " + options);
        for (String option : options) {
            Runnable click = () -> {
                if (popup.count() == 0 || !popup.isVisible()) {
                    openShare.run();
                }
                popup.getByText(option, new Locator.GetByTextOptions().setExact(false)).first().click();
            };
            switch (option) {
                case "WhatsApp" -> whatsApp(where, click);
                case "Copy Link" -> copyLink(where, click);
                case "Download" -> downloadOrOpen(where + " - Download", click);
                default -> lines.add("     " + where + " - " + option + ": not tried (it would send an email)");
            }
        }
        close(popup);
    }

    /** Closes a share popup with its own close button (Escape does not close every one), so it does not cover the page. */
    private void close(Locator popup) {
        if (popup.count() == 0 || !popup.isVisible()) {
            return;
        }
        Locator closeButton = popup.locator(".ant-modal-close");
        if (closeButton.count() > 0) {
            closeButton.first().click();
        } else {
            page.keyboard().press("Escape");
        }
        page.waitForCondition(() -> popup.count() == 0 || !popup.isVisible(), new Page.WaitForConditionOptions().setTimeout(10_000));
    }

    private static boolean isWhatsApp(String url) {
        return url.contains("whatsapp.com") || url.contains("wa.me");
    }

    /** The decoded text= of a WhatsApp share address. */
    private static String message(String url) {
        Matcher text = Pattern.compile("[?&]text=([^&]*)").matcher(url);
        return text.find() ? URLDecoder.decode(text.group(1).replace("+", "%2B"), StandardCharsets.UTF_8).strip() : url;
    }

    /** A Turtlemint file link must open the file; other links (e.g. YouTube) are only noted. */
    private String opens(String link) {
        String host = URI.create(link.replaceAll("[)\\].,]+$", "")).getHost();
        if (host == null || !(host.contains("turtlemint") || link.contains("mintpro"))) { // not YouTube and the like
            return "";
        }
        APIResponse response = page.request().get(link, RequestOptions.create().setTimeout(WAIT_MS));
        byte[] body = response.body();
        if (response.status() != 200 || body.length == 0) {
            throw new AssertionError("the link " + shorten(link, 90) + " does not open a file: HTTP " + response.status() + ", " + body.length + " bytes");
        }
        return ", the link opens a " + kind(body) + " of " + kb(body.length);
    }

    private Path save(String where, Runnable click) {
        Download download = page.waitForDownload(new Page.WaitForDownloadOptions().setTimeout(WAIT_MS), click);
        return keep(where, download);
    }

    private Path keep(String where, Download download) {
        String failure = download.failure();
        if (failure != null) {
            throw new AssertionError("the download failed: " + failure);
        }
        Path file = folder.resolve("Share - " + where.replaceAll("[^A-Za-z0-9 ._-]", "_") + " - " + download.suggestedFilename());
        download.saveAs(file);
        try {
            if (Files.size(file) == 0) {
                throw new AssertionError(download.suggestedFilename() + " is empty");
            }
            Allure.addAttachment(where + " - " + download.suggestedFilename(), Files.probeContentType(file), Files.newInputStream(file),
                    download.suggestedFilename().replaceAll(".*(\\.[^.]+)$", "$1"));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return file;
    }

    private static String describe(Path file) {
        try {
            byte[] start = Files.readAllBytes(file);
            return "saved " + file.getFileName() + " (" + kind(start) + ", " + kb(start.length) + ")";
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static String kind(byte[] body) {
        String start = new String(body, 0, Math.min(8, body.length), StandardCharsets.ISO_8859_1);
        String text = start.toLowerCase();
        return start.startsWith("%PDF") ? "PDF" : text.startsWith("<!doc") || text.startsWith("<html") ? "web page" : start.startsWith("\u0089PNG") ? "PNG picture"
                : start.startsWith("\u00ff\u00d8") ? "JPEG picture" : start.startsWith("PK") ? "zip / Office file" : "file";
    }

    private static String kb(long bytes) {
        return Math.max(1, Math.round(bytes / 1024.0)) + " KB";
    }

    /** The PDF viewer is Chrome's own: wait (at most 20 s) until it shows a printed page, so the picture is not blank. */
    private void waitUntilDrawn(Locator viewer) {
        long deadline = System.currentTimeMillis() + 20_000;
        while (System.currentTimeMillis() < deadline) {
            try {
                if (BiDialog.isPrintedPage(javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(viewer.screenshot())))) {
                    return;
                }
            } catch (IOException | RuntimeException e) {
                // not on the screen yet
            }
            page.waitForTimeout(1_000);
        }
    }

    private void closeOtherTabs() {
        for (Page tab : page.context().pages()) {
            if (tab != page) {
                tab.close();
            }
        }
        page.bringToFront();
    }

    private static String shorten(String text, int max) {
        String flat = Text.squash(text);
        return flat.length() <= max ? flat : flat.substring(0, max) + "...";
    }

    /** Waits for a button and says whether it is there. */
    public static boolean present(Locator button) {
        return Waits.appears(button, 10_000);
    }
}
