package com.turtlemint.life.core;

import com.microsoft.playwright.BrowserContext;
import com.microsoft.playwright.BrowserType;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.Playwright;
import com.microsoft.playwright.Tracing;

import java.nio.file.Path;
import java.util.List;
import java.util.Map;

/** The installed Google Chrome, driven by Playwright. Log in once, then give each case its own clean context. */
public final class Browser implements AutoCloseable {
    private static final double ACTION_TIMEOUT_MS = 15_000;
    private static final double PAGE_TIMEOUT_MS = 60_000;

    private final Playwright playwright;
    private final com.microsoft.playwright.Browser chrome;
    private final boolean headless;
    private String loggedInState;

    /** slowMoMs: pause between actions, to follow a run by eye (0 = full speed). */
    public Browser(boolean headless, int slowMoMs) {
        this.headless = headless;
        playwright = Playwright.create(new Playwright.CreateOptions()
                .setEnv(Map.of("PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD", "1")));
        try {
            chrome = playwright.chromium().launch(new BrowserType.LaunchOptions().setChannel("chrome").setHeadless(headless).setSlowMo(slowMoMs)
                    .setArgs(headless ? List.of() : List.of("--start-maximized")));
        } catch (RuntimeException e) {
            playwright.close();
            throw e;
        }
    }

    public Page newPage() {
        var options = new com.microsoft.playwright.Browser.NewContextOptions()
                .setAcceptDownloads(true);
        if (headless) {
            options.setViewportSize(1440, 1000);
        } else {
            // The window's own size and scale. With any other, Chrome resizes the page for every screenshot: it blinks,
            // and the BI viewer starts drawing again each time.
            options.setViewportSize(null);
        }
        if (loggedInState != null) {
            options.setStorageState(loggedInState);
        }
        BrowserContext context = chrome.newContext(options);
        context.grantPermissions(List.of("clipboard-read", "clipboard-write")); // to read what "Copy Link" copied
        context.setDefaultTimeout(ACTION_TIMEOUT_MS);
        context.setDefaultNavigationTimeout(PAGE_TIMEOUT_MS);
        return context.newPage();
    }

    /** Keeps this page's login for every later {@link #newPage()}. */
    public void rememberLogin(Page page) {
        loggedInState = page.context().storageState();
    }

    /** Records every action with page snapshots and network calls, for "playwright show-trace". */
    public static void startTrace(Page page) {
        page.context().tracing().start(new Tracing.StartOptions().setScreenshots(true).setSnapshots(true));
    }

    /** Saves the recording to file, or throws it away when file is null. */
    public static void stopTrace(Page page, Path file) {
        page.context().tracing().stop(file == null ? new Tracing.StopOptions() : new Tracing.StopOptions().setPath(file));
    }

    @Override
    public void close() {
        try {
            chrome.close();
        } finally {
            playwright.close();
        }
    }
}
