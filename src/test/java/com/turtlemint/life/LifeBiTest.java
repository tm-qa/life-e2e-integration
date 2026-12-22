package com.turtlemint.life;

import com.microsoft.playwright.Page;
import com.turtlemint.life.config.Settings;
import com.turtlemint.life.core.Browser;
import com.turtlemint.life.data.TestCase;
import com.turtlemint.life.data.TestSheet;
import com.turtlemint.life.flow.LifeJourney;
import com.turtlemint.life.pages.LoginPage;
import io.qameta.allure.Allure;
import io.qameta.allure.model.Status;
import org.testng.annotations.AfterClass;
import org.testng.annotations.BeforeClass;
import org.testng.annotations.DataProvider;
import org.testng.annotations.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** One test per sheet row of the chosen insurer. The steps are in {@link LifeJourney}; this class handles login and results. */
public class LifeBiTest {
    private final Settings settings = new Settings();
    private final List<Map<String, String>> results = new ArrayList<>();
    private final Path output = Path.of("output",
            LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd_HH-mm-ss")));
    private Browser browser;

    @DataProvider
    public Object[][] cases() {
        return TestSheet.read(Path.of(settings.get("input", "data/life_testcases.xlsx")), settings.insurer(), settings.get("case", ""))
                .stream().map(c -> new Object[]{c}).toArray(Object[][]::new);
    }

    @BeforeClass
    public void login() {
        settings.insurer(); // a wrong setting should fail before a browser opens
        browser = new Browser(settings.headless(), settings.number("slowMo", 0));
        Page page = browser.newPage();
        Page life = new LoginPage(page).loginAndOpenLife(settings.loginUrl(),
                settings.required("LIFE_USERNAME"), settings.required("LIFE_OTP"));
        life.locator("text=Get Quotes & BI for").waitFor();
        browser.rememberLogin(life);
        page.context().close();
    }

    @Test(dataProvider = "cases")
    public void quoteAndBi(TestCase data) throws IOException {
        Path folder = Files.createDirectories(output.resolve(data.id()));
        Map<String, String> result = newResult(data);
        String title = String.join(" | ", data.id(), data.get("Insurer"), data.get("PlanName"), data.get("Category"));
        Allure.getLifecycle().updateTestCase(test -> test.setName(title));
        Allure.feature(data.get("Insurer"));
        Allure.story(data.get("PlanName"));
        Page page = browser.newPage();
        Browser.startTrace(page);
        Path trace = folder.resolve("trace.zip");
        try {
            new LifeJourney(settings, page, data, folder, result).run();
            result.put("Status", "PASS");
            trace = null; // only failures need one
        } catch (RuntimeException | AssertionError e) {
            result.put("Status", "FAIL");
            result.put("Reason", String.valueOf(e.getMessage()));
            result.put("Trace", trace.toString());
            if (result.get("BI_Checks").isEmpty()) { // say it, so that nobody reads the passed steps as a verified BI
                result.put("BI_Checks", "NOT DONE");
                Allure.step("BI verification NOT DONE: the case stopped before there was a BI to check", Status.SKIPPED);
            }
            throw e;
        } finally {
            Browser.stopTrace(page, trace);
            page.context().close();
            attachBi(result.get("BI_File"));
        }
    }

    private static void attachBi(String file) throws IOException {
        if (!file.isEmpty()) {
            Allure.addAttachment("Benefit Illustration", "application/pdf", Files.newInputStream(Path.of(file)), ".pdf");
        }
    }

    private Map<String, String> newResult(TestCase data) {
        Map<String, String> result = new LinkedHashMap<>();
        for (String column : List.of("TC_No", "Insurer", "PlanName", "Category", "PlanOption")) {
            result.put(column, data.get(column));
        }
        for (String column : List.of("Status", "ProductCode", "QuotedPlan", "Premium", "PolicyTerm", "PayTerm", "OrderId", "Note", "Reason",
                "Riders", "Rider_Checks", "BI_OnScreen", "BI_Checks", "Details_Checks", "Compare_Checks", "Lead_Checks", "ActivityPoints_Checks", "Share_Checks", "BI_FailedTries", "BI_File", "Timeline_File", "Trace")) {
            result.put(column, "");
        }
        results.add(result);
        return result;
    }

    @AfterClass(alwaysRun = true)
    public void finish() {
        if (browser != null) {
            browser.close();
        }
        TestSheet.writeResults(output.resolve("results.xlsx"), results);
        System.out.println("Results: " + output.toAbsolutePath());
    }
}
