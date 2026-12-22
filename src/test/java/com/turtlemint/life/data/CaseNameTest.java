package com.turtlemint.life.data;

import org.testng.Assert;
import org.testng.annotations.Test;

import java.util.Map;

/** The customer is named after the case when the sheet's Name is empty (no browser). */
public class CaseNameTest {
    @Test
    public void namesInWords() {
        Assert.assertEquals(TestCase.caseName("TC_01"), "Test One");
        Assert.assertEquals(TestCase.caseName("TC_07"), "Test Seven");
        Assert.assertEquals(TestCase.caseName("TC_12"), "Test Twelve");
        Assert.assertEquals(TestCase.caseName("TC_20"), "Test Twenty");
        Assert.assertEquals(TestCase.caseName("tc 21"), "Test Twenty One");
        Assert.assertEquals(TestCase.caseName("TC_105"), "Test One Hundred Five");
        Assert.assertEquals(TestCase.caseName("Smoke"), "Test Case");
    }

    @Test
    public void emptyNameComesFromTheCase() {
        Assert.assertEquals(new TestCase(Map.of("TC_No", "TC_03", "Name", "")).get("Name"), "Test Three");
        Assert.assertEquals(new TestCase(Map.of("TC_No", "TC_03")).get("Name"), "Test Three");
    }

    @Test
    public void aNameInTheSheetIsKept() {
        Assert.assertEquals(new TestCase(Map.of("TC_No", "TC_03", "Name", "Ravi Kumar")).get("Name"), "Ravi Kumar");
    }

    @Test
    public void childPlanParent() {
        TestCase child = new TestCase(Map.of("TC_No", "TC_02", "ProposerIsInsured", "No"));
        Assert.assertEquals(child.get("Name"), "Test Two");
        Assert.assertEquals(child.get("Proposer_Name"), "Test Two Parent");
        Assert.assertEquals(new TestCase(Map.of("TC_No", "TC_02", "ProposerIsInsured", "Yes")).get("Proposer_Name"), "");
    }
}
