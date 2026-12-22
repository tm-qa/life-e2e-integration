package com.turtlemint.life;

import com.turtlemint.life.core.Text;
import com.turtlemint.life.data.TestCase;
import org.testng.Assert;
import org.testng.annotations.DataProvider;
import org.testng.annotations.Test;

import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.xpath.XPathFactory;
import java.util.Map;

/** Values typed in the sheet with other capitals or spaces must still find the site's option (no browser). */
public class SheetValuesTest {
    @DataProvider
    public Object[][] values() {
        return new Object[][]{ // site, sheet, same?
                {"Half-Yearly", " HALF  yearly ", true},
                {"Married With Kids", "marriedwithkids", true},
                {"Pension / retirement", "PENSION/Retirement", true},
                {"Life Plus : With Accidental Death Benefit", "life plus: with accidental death benefit", true},
                {"10 years", "10", true},
                {"10 years", "10 YEARS", true},
                {"1 lakh", "1", true},
                {"10 lakhs", "10 Lakh", true},
                {"₹1 Crs", "1 CRS", true},
                {"@ 4%", "@4%", true},
                // short forms: the number alone, or another spelling of the unit
                {"₹2 Crs", "2", true},
                {"₹2 Crs", "2 crore", true},
                {"₹2 Crs", "2CR", true},
                {"₹1.50 Crs", "1.5", true},
                {"₹1.50 Crs", "1.5 Cr", true},
                {"₹1.10 Crs", "1.10 Cr", true},
                {"₹1.10 Crs", "1.1 cr", true},
                {"₹1 Crs", "1 Cr", true},
                {"₹1 Crs", "1cr", true},
                {"₹25 Lakhs", "25 Lakh", true},
                {"₹1.50 Crs", "1.05 Cr", false},
                // lakh is spelled lakh, lakhs, lac or lacs on different screens
                {"10 Lac to 15 Lac", "10 Lakh to 15 Lakh", true},
                {"10 Lac to 15 Lac", "10 lakhs to 15 lakhs", true},
                {"10 Lakh to 15 Lakh", "10 Lac to 15 Lac", true},
                {"10 lakhs", "10 Lakh", true},
                {"10 lakhs", "10 Lac", true},
                {"10 lakhs", "10 lacs", true},
                {"10 Lac to 15 Lac", "15 Lakh to 20 Lakh", false},
                {"Less than 3 Lac", "less than 3 lakh", true},
                {"15 Lac+", "15 Lakh+", true},
                {"₹50 Lakhs", "50", true},
                {"₹50 Lakhs", "50 lac", true},
                {"@ 8%", "8", true},
                {"@ 8%", "8%", true},
                {"@ 8%", "@8", true},
                {"8%", "@ 8%", true},
                {"10 years", "10 yrs", true},
                {"Automation Test", "AUTOMATION test", true},
                {"automation test", "Automation  Test", true},
                {"₹2 Crs", "20", false},
                {"@ 8%", "4", false},
                {"₹2 Crs", "2 lakhs", false},
                {"@ 4%", "4 years", false},
                {"100 years", "10", false},
                {"Life Plus", "Life", false},
                {"Yearly", "Half-Yearly", false},
                {"10 lakhs", "10 years", false},
        };
    }

    @Test(dataProvider = "values")
    public void ignoresCapitalsAndSpaces(String site, String sheet, boolean same) throws Exception {
        Assert.assertEquals(Text.same(site, sheet), same);
        var page = DocumentBuilderFactory.newInstance().newDocumentBuilder().newDocument();
        page.appendChild(page.createElement("li")).setTextContent("\n " + site + " ");
        String found = XPathFactory.newInstance().newXPath().evaluate("count(//li[" + Text.xpathSame(".", sheet) + "])", page);
        Assert.assertEquals(found, same ? "1" : "0");
    }

    @Test
    public void readsColumnsDatesAndAmounts() {
        TestCase row = new TestCase(Map.of("tc_no ", "TC_01", " PLANNAME", " Sanchay  Plus ", "Dob", "15-6-1990", "category", "TERM  insurance"));
        Assert.assertEquals(row.id(), "TC_01");
        Assert.assertEquals(row.get("PlanName"), "Sanchay Plus");
        Assert.assertEquals(row.dateOfBirth().toString(), "1990-06-15");
        Assert.assertTrue(row.isTerm());
        Assert.assertEquals(Text.rupees(" 1 LAKH "), 100_000);
        Assert.assertEquals(Text.rupees("₹ 1,00,000"), 100_000);
        Assert.assertEquals(Text.rupees("Rs. 2 Crore"), 20_000_000);
    }

    @Test
    public void shortAmountsInTheSheet() {
        Assert.assertEquals(Text.cover("2"), 20_000_000);           // 2 = ₹2 Crs
        Assert.assertEquals(Text.cover("1.5"), 15_000_000);
        Assert.assertEquals(Text.cover("₹2 Crs"), 20_000_000);
        Assert.assertEquals(Text.cover("2 crore"), 20_000_000);
        Assert.assertEquals(Text.cover("50"), 5_000_000);           // 50 = ₹50 Lakhs
        Assert.assertEquals(Text.cover("50 lakhs"), 5_000_000);
        Assert.assertEquals(Text.cover("20000000"), 20_000_000);
        Assert.assertEquals(Text.amount("1"), 100_000);             // 1 = 1 lakh
        Assert.assertEquals(Text.amount("100000"), 100_000);
        Assert.assertEquals(Text.amount("5 lakh"), 500_000);
        Assert.assertEquals(Text.amount("0"), 0);
        Assert.assertEquals(new TestCase(Map.of("SumAssured", "1", "Result_SumAssured", "2")).finalSumAssured(), 20_000_000);
    }
}
