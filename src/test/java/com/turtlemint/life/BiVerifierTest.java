package com.turtlemint.life;

import com.turtlemint.life.bi.BiVerifier;
import com.turtlemint.life.bi.BiVerifier.Check;
import com.turtlemint.life.bi.BiVerifier.Expected;
import com.turtlemint.life.bi.BiVerifier.Result;
import com.turtlemint.life.bi.DetailsVerifier;
import com.turtlemint.life.bi.RiderPremiumVerifier;
import com.turtlemint.life.bi.RiderPremiumVerifier.Added;
import com.turtlemint.life.data.Quote;
import com.turtlemint.life.data.Quote.Rider;
import org.testng.Assert;
import org.testng.annotations.DataProvider;
import org.testng.annotations.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** The BI checks against the text of real BIs (test customer), without a browser. */
public class BiVerifierTest {
    private static final String ME = "Automation Test";

    /** Sample file, the case it was made for. */
    @DataProvider
    public Object[][] samples() {
        return new Object[][]{
                {"ICICIPRULI", term("iProtect Smart Plus", 18_314, new Rider("Health Protect", 500_000, 1_000, 3_083))},
                {"BAJAJLI", term("isecure II", 21_147, new Rider("Critical Illness Benefit", 100_000, 1_000, 527))},
                {"MAXLIFELI", term("Smart Secure Plus", 17_959, new Rider("Accident Cover", 50_000, 10, 30))},
                {"TATAAIALI", new Expected(List.of(ME), 36, 0, "Male", false, "Sampoorna Raksha Promise", "Life Promise: Without ROP",
                        10_000_000, 29, 29, "Yearly", 16_502, 0, List.of())},
                {"HDFCLI", sanchay(List.of())},
                {"HDFCLI_rider", sanchay(List.of(new Rider("Income Benefit on Accidental Disability", 300_000, 1_000, 153)))}};
    }

    private static Expected term(String plan, long premium, Rider rider) {
        return new Expected(List.of(ME), 36, 0, "Male", false, plan, "Life", 10_000_000, 29, 29, "Yearly", premium, 0, List.of(rider));
    }

    private static Expected sanchay(List<Rider> riders) {
        return new Expected(List.of(ME), 36, 0, "Male", null, "Sanchay Par Advantage", "Immediate Income", 1_190_000, 25, 10,
                "Yearly", 100_000, riders.stream().mapToLong(Rider::premium).sum(), riders);
    }

    @Test(dataProvider = "samples")
    public void correctBiPasses(String sample, Expected right) throws IOException {
        Assert.assertEquals(failed(sample, right), List.of());
    }

    /** One wrong value at a time: exactly that check must fail. */
    @Test(dataProvider = "samples")
    public void eachDifferenceFails(String sample, Expected e) throws IOException {
        Assert.assertEquals(failed(sample, with(e, List.of("Automation Tes"), e.age(), e.frequency(), e.policyTerm(), e.payTerm(), e.sumAssured(), e.premium(), e.riders())), List.of("Name"));
        Assert.assertEquals(failed(sample, with(e, e.names(), 37, e.frequency(), e.policyTerm(), e.payTerm(), e.sumAssured(), e.premium(), e.riders())), List.of("Age"));
        Assert.assertEquals(failed(sample, with(e, e.names(), e.age(), "Half-Yearly", e.policyTerm(), e.payTerm(), e.sumAssured(), e.premium(), e.riders())), List.of("Payment frequency"));
        Assert.assertEquals(failed(sample, with(e, e.names(), e.age(), e.frequency(), 28, e.payTerm(), e.sumAssured(), e.premium(), e.riders())), List.of("Policy term"));
        Assert.assertEquals(failed(sample, with(e, e.names(), e.age(), e.frequency(), e.policyTerm(), 12, e.sumAssured(), e.premium(), e.riders())), List.of("Premium payment term"));
        Assert.assertEquals(failed(sample, with(e, e.names(), e.age(), e.frequency(), e.policyTerm(), e.payTerm(), 5_000_000, e.premium(), e.riders())), List.of("Sum assured"));
        Assert.assertEquals(failed(sample, with(e, e.names(), e.age(), e.frequency(), e.policyTerm(), e.payTerm(), e.sumAssured(), e.premium() + 500, e.riders())), List.of("Premium"));
        for (Rider r : e.riders()) {
            Assert.assertEquals(failed(sample, riders(e, new Rider("Unknown Rider", r.cover(), 1, r.premium()))), List.of("Rider name", "Rider amount", "Rider premium"));
            Assert.assertEquals(failed(sample, riders(e, new Rider(r.name(), r.cover() * 2, r.coverRounding(), r.premium()))), List.of("Rider amount"));
            Assert.assertEquals(failed(sample, riders(e, new Rider(r.name(), r.cover(), r.coverRounding(), r.premium() + 5))), List.of("Rider premium"));
        }
    }

    /** A rider that was chosen but is not opted in the BI must not pass because its name is mentioned somewhere. */
    @Test
    public void riderNotOptedFails() throws IOException {
        Expected e = term("Smart Secure Plus", 17_959, new Rider("WOP Plus Rider", 0, 1, 120));
        Assert.assertEquals(failed("MAXLIFELI", e), List.of("Rider name", "Rider premium"));
    }

    /** ICICI: year 1 is discounted. The first year is checked, the later premium only reported and never accepted instead. */
    @Test
    public void firstYearPremium() throws IOException {
        List<Check> checks = verify("ICICIPRULI", term("iProtect Smart Plus", 18_314, new Rider("Health Protect", 500_000, 1_000, 3_083)));
        Assert.assertTrue(checks.toString().contains("INFO  Premium from year 2: 21002"), checks.toString());
        Assert.assertEquals(failed("ICICIPRULI", term("iProtect Smart Plus", 21_002, new Rider("Health Protect", 500_000, 1_000, 3_083))), List.of("Premium"));
    }

    /** Two riders with the same amount: each must get its own premium. */
    @Test
    public void severalRiders() throws IOException {
        Rider death = new Rider("Accidental Death Benefit", 1_000_000, 1_000, 641);
        Rider disability = new Rider("Accidental Permanent Total/ Partial Disability Benefit", 1_000_000, 1_000, 452);
        Rider illness = new Rider("Critical Illness Benefit", 100_000, 1_000, 527);
        Expected e = term("isecure II", 22_239, death);
        Assert.assertEquals(failed("BAJAJLI_3riders", with(e, e.names(), 36, "Yearly", 29, 29, 10_000_000, 22_239, List.of(death, disability, illness))), List.of());
        Assert.assertEquals(failed("BAJAJLI_3riders", riders(e, new Rider(disability.name(), 1_000_000, 1_000, 641))), List.of("Rider premium"));
        Expected max = term("Smart Secure Plus", 19_708, death);
        Assert.assertEquals(failed("MAXLIFELI_2riders", with(max, max.names(), 36, "Yearly", 29, 29, 10_000_000, 19_708,
                List.of(new Rider("Accident Cover", 50_000, 10, 30), new Rider("WOP Plus Rider", 0, 1, 1_749)))), List.of());
    }

    @Test
    public void tataRider() throws IOException {
        Rider rider = new Rider("Health Buddy - Accidental Total and Permanent Disability", 100_000, 1_000, 29);
        Assert.assertEquals(failed("TATAAIALI_rider", term("Sampoorna Raksha Promise", 16_531, rider)), List.of());
        Assert.assertEquals(failed("TATAAIALI_rider", term("Sampoorna Raksha Promise", 16_531,
                new Rider(rider.name(), 200_000, 1_000, 35))), List.of("Rider amount", "Rider premium"));
    }

    /** One rupee apart is mentioned as a warning, two rupees fail. */
    @Test
    public void roundingIsAWarning() throws IOException {
        Assert.assertTrue(verify("MAXLIFELI_2riders", term("Smart Secure Plus", 19_707, new Rider("Accident Cover", 50_000, 10, 30))).toString()
                .contains("WARN  Premium: expected 19707, BI has 19708 (₹1 difference: rounding)"));
        Assert.assertEquals(failed("MAXLIFELI_2riders", term("Smart Secure Plus", 19_706, new Rider("Accident Cover", 50_000, 10, 30))), List.of("Premium"));
    }

    @Test
    public void riderAndFinalPremium() {
        Assert.assertEquals(RiderPremiumVerifier.verify(List.of(
                new Added("same", 527, 20_620, 21_147), new Added("rounded", 527, 20_620, 21_148), new Added("wrong", 527, 20_620, 21_160),
                new Added("not shown", 0, 15_231, 18_314), new Added("investment", 120, 0, 0))).stream().map(c -> c.result().name()).toList(),
                List.of("PASS", "WARN", "FAIL", "INFO", "INFO"));
    }

    @Test
    public void viewDetailsPage() {
        Map<String, String> box = new LinkedHashMap<>();
        String[] lines = {"Policy Term", "29 yrs", "Premium Payment Term", "29 yrs", "Base Premium", "₹ 20,619", "GST", "₹ 0", "Riders:", "",
                "Critical Illness Benefit", "₹ 527", "Total premium/Year", "₹ 21,147"};
        for (int i = 0; i < lines.length; i += 2) {
            box.put(lines[i], lines[i + 1]);
        }
        Quote quote = new Quote("isecure II", "Life", false, 21_147, 1, 29, 29, "", List.of(new Rider("Critical Illness Benefit", 100_000, 1_000, 527)));
        Assert.assertEquals(DetailsVerifier.verify(box, quote).stream().map(c -> c.field() + " " + c.result()).toList(),
                List.of("Policy term PASS", "Premium payment term PASS", "Critical Illness Benefit premium PASS", "Base premium WARN", "Total premium PASS"));
        box.put("Total premium/Year", "₹ 21,150");
        box.put("Policy Term", "30 yrs");
        Assert.assertEquals(DetailsVerifier.verify(box, quote).stream().filter(c -> c.result() == Result.FAIL).map(Check::field).toList(),
                List.of("Policy term", "Total premium"));
    }

    private static Expected with(Expected e, List<String> names, int age, String frequency, int policyTerm, int payTerm,
                                 long sumAssured, long premium, List<Rider> riders) {
        return new Expected(names, age, e.proposerAge(), e.gender(), e.tobacco(), e.plan(), e.option(), sumAssured, policyTerm,
                payTerm, frequency, premium, e.ridersOnTop(), riders);
    }

    private static Expected riders(Expected e, Rider rider) {
        return with(e, e.names(), e.age(), e.frequency(), e.policyTerm(), e.payTerm(), e.sumAssured(), e.premium(), List.of(rider));
    }

    private static List<String> failed(String sample, Expected expected) throws IOException {
        return verify(sample, expected).stream().filter(c -> c.result() == Result.FAIL).map(Check::field).toList();
    }

    private static List<Check> verify(String sample, Expected expected) throws IOException {
        return new BiVerifier(Files.readString(Path.of("src/test/resources/bi-samples/" + sample + ".txt"))).verify(expected);
    }
}
