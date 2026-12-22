package com.turtlemint.life.data;

import com.turtlemint.life.data.TestCase.Feature;
import org.testng.Assert;
import org.testng.annotations.Test;

import java.util.EnumSet;
import java.util.Map;
import java.util.Set;

/** The Functionality cell of the sheet: which extra functionality a case tests. */
public class FunctionalityColumnTest {
    @Test
    public void emptyMeansNone() {
        Assert.assertEquals(features(""), Set.of());
        Assert.assertEquals(features("No"), Set.of());
        Assert.assertEquals(new TestCase(Map.of("TC_No", "x")).features(), Set.of()); // sheet without the column
    }

    @Test
    public void eachOne() {
        Assert.assertEquals(features("ShareTopPlans"), EnumSet.of(Feature.SHARE_TOP_PLANS));
        Assert.assertEquals(features("ShareResult"), EnumSet.of(Feature.SHARE_RESULT));
        Assert.assertEquals(features(" share result page "), EnumSet.of(Feature.SHARE_RESULT));
        Assert.assertEquals(features("ShareBI"), EnumSet.of(Feature.SHARE_BI));
        Assert.assertEquals(features("SharePDP"), EnumSet.of(Feature.SHARE_PDP));
        Assert.assertEquals(features("SharePDPPage"), EnumSet.of(Feature.SHARE_PDP));
        Assert.assertEquals(features("PDPDownload"), EnumSet.of(Feature.PDP_DOWNLOAD));
        Assert.assertEquals(features("ShareCompare"), EnumSet.of(Feature.COMPARE));
        Assert.assertEquals(features("CompareFlow"), EnumSet.of(Feature.COMPARE));
        Assert.assertEquals(features("compare"), EnumSet.of(Feature.COMPARE));
        Assert.assertEquals(features("LeadFlow"), EnumSet.of(Feature.LEAD));
        Assert.assertEquals(features("Lead Check"), EnumSet.of(Feature.LEAD));
        Assert.assertEquals(features("ActivityPoints"), EnumSet.of(Feature.ACTIVITY_POINTS));
        Assert.assertEquals(features("activity points"), EnumSet.of(Feature.ACTIVITY_POINTS));
    }

    @Test
    public void severalAndAll() {
        Assert.assertEquals(features("ShareResult; LeadFlow"), EnumSet.of(Feature.SHARE_RESULT, Feature.LEAD));
        Assert.assertEquals(features("CompareFlow,ActivityPoints"), EnumSet.of(Feature.COMPARE, Feature.ACTIVITY_POINTS));
        Assert.assertEquals(features("ShareBI\nSharePDP"), EnumSet.of(Feature.SHARE_BI, Feature.SHARE_PDP));
        Assert.assertEquals(features("All"), EnumSet.allOf(Feature.class));
    }

    @Test
    public void olderShareColumnStillWorks() {
        Assert.assertEquals(new TestCase(Map.of("TC_No", "x", "Share", "ShareResultPage")).features(), EnumSet.of(Feature.SHARE_RESULT));
    }

    @Test
    public void wrongValueIsReported() {
        IllegalArgumentException e = Assert.expectThrows(IllegalArgumentException.class, () -> features("ShareCheckout"));
        Assert.assertTrue(e.getMessage().contains("ShareCheckout") && e.getMessage().contains("LeadFlow"), e.getMessage());
    }

    private static Set<Feature> features(String cell) {
        return new TestCase(Map.of("TC_No", "x", "Functionality", cell)).features();
    }
}
