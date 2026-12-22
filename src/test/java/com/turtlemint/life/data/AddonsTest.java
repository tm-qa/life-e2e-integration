package com.turtlemint.life.data;

import org.testng.Assert;
import org.testng.annotations.Test;

import java.nio.file.Path;
import java.util.List;
import java.util.Map;

/** The Addons cell of the sheet. */
public class AddonsTest {
    /** name : option : amount, option and amount only if there are any. */
    @Test
    public void oneColumn() {
        Assert.assertEquals(addons("Accidental Death Benefit"), List.of(new TestCase.Addon("Accidental Death Benefit", "", "")));
        Assert.assertEquals(addons("Health Protect:20 CI Package"), List.of(new TestCase.Addon("Health Protect", "20 CI Package", "")));
        Assert.assertEquals(addons("Accident Cover : 50000"), List.of(new TestCase.Addon("Accident Cover", "", "50000")));
        Assert.assertEquals(addons("Accident Cover : : ₹ 10 Lakhs"), List.of(new TestCase.Addon("Accident Cover", "", "₹ 10 Lakhs")));
        Assert.assertEquals(addons("A : Return of Premium=No; B=Yes : 1,00,000\n\nC : Critical"),
                List.of(new TestCase.Addon("A", "Return of Premium=No; B=Yes", "1,00,000"), new TestCase.Addon("C", "Critical", "")));
        Assert.assertThrows(IllegalArgumentException.class, () -> addons("A : B : C"));
    }

    /** Sheets with Addon1, Addon1_Option, Addon1_Cover still work. */
    @Test
    public void earlierLayout() {
        Assert.assertEquals(new TestCase(Map.of("TC_No", "x", "Addon1", "A", "Addon1_Option", "B", "Addon1_Cover", "5000")).addons(),
                List.of(new TestCase.Addon("A", "B", "5000")));
    }

    private static List<TestCase.Addon> addons(String cell) {
        return new TestCase(Map.of("TC_No", "x", "Addons", cell)).addons();
    }

    @Test
    public void noAddons() {
        Assert.assertEquals(addons(""), List.of());
        Assert.assertEquals(addons("none"), List.of());
    }

    /** Every Addons cell of the delivered sheet can be read. */
    @Test
    public void deliveredSheetIsReadable() {
        TestSheet.readAll(Path.of("data/life_testcases.xlsx")).forEach(data -> System.out.println(data.id() + " " + data.addons()));
    }
}
