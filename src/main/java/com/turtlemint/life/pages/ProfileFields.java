package com.turtlemint.life.pages;

import java.util.Map;

/**
 * Which sheet column fills which field of the profile, by the label shown on the site. All categories share this list:
 * each shows only some of the fields. When the site gets a new field, add its label here and a column in the sheet.
 */
final class ProfileFields {
    private static final Map<String, String> COLUMNS = Map.ofEntries(
            // Tell us about the Insured
            Map.entry("Is proposer & insured the same person ?", "ProposerIsInsured"),
            Map.entry("Insured Name", "Name"),
            Map.entry("Child's Name", "Name"),
            Map.entry("Gender", "Gender"),
            Map.entry("Date of birth", "DOB"),
            Map.entry("Approx. annual Income", "AnnualIncome"),
            Map.entry("Smoke or Chew Tobacco", "Tobacco"),
            Map.entry("Pincode", "Pincode"),
            // Professional Details of Insured (Term)
            Map.entry("Occupation", "Occupation"),
            Map.entry("Educational Qualification", "Qualification"),
            Map.entry("Sum Assured Amount", "SumAssured"),
            // Suitability Questions
            Map.entry("Life Stage", "LifeStage"),
            Map.entry("Investment Goals", "InvestmentGoal"),
            Map.entry("Risk Appetite", "RiskAppetite"),
            Map.entry("Existing Life Insurance Policy Cover", "ExistingCover"),
            // How much would you like to invest? / Investment & Payout Details
            Map.entry("Payment Frequency", "PaymentFrequency"),
            Map.entry("Premium Frequency", "PaymentFrequency"),
            Map.entry("Amount", "InvestmentAmount"),
            Map.entry("Invest for, i.e. premium paying term (PPT)", "PayTerm"),
            Map.entry("Invest for (PPT)", "PayTerm"),
            Map.entry("Pay for (Premium Payment Term)", "PayTerm"),
            Map.entry("Policy Term (PT)", "PolicyTerm"),
            Map.entry("Pension starts after (Deferment Period)", "DefermentPeriod"),
            Map.entry("Get pension for", "PensionFor"),
            Map.entry("Joint life member's date of birth", "JointLifeDOB"),
            // Save Your Quote
            Map.entry("Customer Name", "Name"));

    /** Asked again on "Tell us about the Proposer", for the other person. */
    private static final Map<String, String> PROPOSER_COLUMNS = Map.of(
            "Proposer Name", "Proposer_Name",
            "Gender", "Proposer_Gender",
            "Date of Birth", "Proposer_DOB",
            "Approx. annual Income", "AnnualIncome");

    private ProfileFields() {
    }

    static String column(String step, String label) {
        String column = (step.contains("Proposer") ? PROPOSER_COLUMNS : COLUMNS).get(label);
        if (column == null) {
            throw new AssertionError("The site has a new field '" + label + "' on '" + step
                    + "': add it to ProfileFields and to the sheet");
        }
        return column;
    }
}
