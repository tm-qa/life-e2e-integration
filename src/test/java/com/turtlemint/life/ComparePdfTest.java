package com.turtlemint.life;

import com.turtlemint.life.bi.BiVerifier.Check;
import com.turtlemint.life.bi.BiVerifier.Result;
import com.turtlemint.life.pages.ComparePage;
import org.testng.Assert;
import org.testng.annotations.Test;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

/** The comparison PDF after ticking 3 features and recommending a plan (text of a real one), no browser. */
public class ComparePdfTest {
    private static final List<String> TICKED = List.of("Premium Payment Term", "Life Cover/Death Benefit", "Payout Options");
    private static final List<String> NOT_TICKED = List.of("Policy Term", "Cover Upto Age", "Selected Rider", "Inception Year",
            "Claim Settlement Ratio", "Solvency Ratio", "Number Of Lives Insured", "Asset Under Management", "Branches Across India");

    private static String pdf() throws Exception {
        return Files.readString(Path.of("src/test/resources/compare-samples/three-ticked-recommended.txt"));
    }

    private static List<Result> results(List<Check> checks) {
        return checks.stream().map(Check::result).toList();
    }

    @Test
    public void onlyTheTickedFeatures() throws Exception {
        List<Check> checks = new ComparePage(null).verifyPdf(pdf(), TICKED, NOT_TICKED, true);
        Assert.assertEquals(results(checks), List.of(Result.PASS, Result.PASS, Result.PASS), checks.toString());
    }

    @Test
    public void aMissingTickedFeatureFails() throws Exception {
        List<Check> checks = new ComparePage(null).verifyPdf(pdf(), List.of("Premium Payment Term", "Inception Year"), List.of(), false);
        Assert.assertEquals(results(checks).get(0), Result.FAIL);
    }

    @Test
    public void planNamesAreNotFeatures() throws Exception {
        // The second plan is "Life Plus : With Accidental Death Benefit"; the feature of that name was not ticked.
        List<Check> checks = new ComparePage(null).verifyPdf(pdf(), TICKED, List.of("Accidental Death Benefit"), false);
        Assert.assertEquals(checks.get(1).result(), Result.PASS, checks.get(1).found());
    }

    @Test
    public void anUntickedFeatureInThePdfFails() throws Exception {
        // "Policy Term" is only in the disclaimer ("policy terms"), which is not searched; "Payout Options" is in the comparison.
        List<Check> checks = new ComparePage(null).verifyPdf(pdf(), List.of("Premium Payment Term"), List.of("Policy Term", "Payout Options"), false);
        Assert.assertEquals(results(checks).get(1), Result.FAIL);
        Assert.assertTrue(checks.get(1).found().contains("Payout Options") && !checks.get(1).found().contains("Policy Term"), checks.get(1).found());
    }
}
