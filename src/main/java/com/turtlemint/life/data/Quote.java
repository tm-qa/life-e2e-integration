package com.turtlemint.life.data;

import java.util.List;

/**
 * What the chosen plan card shows just before its BI is opened.
 * premium: one instalment; investment plans show it rounded (₹ 1.00 L), see premiumRounding.
 * policyTerm: 0 when the card does not tell it.
 */
public record Quote(String plan, String option, boolean investment, long premium, long premiumRounding,
                    int payTerm, int policyTerm, String details, List<Rider> riders) {

    /** A ticked add-on as its row shows it; cover 0 = the row shows no cover amount. */
    public record Rider(String name, long cover, long coverRounding, long premium) {
    }
}
