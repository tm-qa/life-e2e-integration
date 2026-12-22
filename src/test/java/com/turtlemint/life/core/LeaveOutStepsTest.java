package com.turtlemint.life.core;

import io.qameta.allure.Allure;
import io.qameta.allure.model.StepResult;
import io.qameta.allure.model.TestResult;
import org.testng.Assert;
import org.testng.annotations.Test;

import java.nio.file.Path;
import java.util.List;
import java.util.UUID;

/** A step with no picture and nothing else to show is left out of the report; one with checks stays (no browser). */
public class LeaveOutStepsTest {
    @Test
    public void emptyStepsAreLeftOut() {
        var allure = Allure.getLifecycle();
        String uuid = UUID.randomUUID().toString();
        allure.scheduleTestCase(new TestResult().setUuid(uuid).setName("leave out"));
        allure.startTestCase(uuid);
        Steps steps = new Steps("T", null, Path.of(System.getProperty("java.io.tmpdir")));
        steps.runWithoutPicture("empty", "test", () -> { });
        steps.runWithoutPicture("with checks", "test", () -> Allure.addAttachment("Checks", "PASS"));
        steps.runWithoutPicture("with a sub-step", "test", () -> Allure.step("inner"));
        List<String> names = new java.util.ArrayList<>();
        allure.updateTestCase(uuid, test -> test.getSteps().stream().map(StepResult::getName).forEach(names::add));
        allure.stopTestCase(uuid);
        Assert.assertEquals(names, List.of("2 with checks", "3 with a sub-step"));
    }
}
