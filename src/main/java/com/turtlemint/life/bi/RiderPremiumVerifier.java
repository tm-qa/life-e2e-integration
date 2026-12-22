package com.turtlemint.life.bi;

import com.turtlemint.life.bi.BiVerifier.Check;
import com.turtlemint.life.bi.BiVerifier.Result;

import java.util.ArrayList;
import java.util.List;

/** Quotes page: after a rider is ticked, final premium = premium before + rider premium. One rupee of rounding is a WARN. */
public final class RiderPremiumVerifier {
    private static final String WHERE = "quotes page";

    /** premium 0: the site shows none for this rider. before/after 0: investment card, which shows rounded lakhs only. */
    public record Added(String rider, long premium, long before, long after) {
        @Override
        public String toString() {
            return rider + ": rider premium " + (premium > 0 ? "₹" + premium : "not shown by the site")
                    + (after > 0 ? ", final premium ₹" + before + " -> ₹" + after : "");
        }
    }

    private RiderPremiumVerifier() {
    }

    public static List<Check> verify(List<Added> riders) {
        List<Check> checks = new ArrayList<>();
        for (Added added : riders) {
            if (added.premium() == 0) {
                checks.add(new Check(added.rider() + " premium", "", "not shown by the site"
                        + (added.after() > 0 ? "; the final premium rose by ₹" + (added.after() - added.before()) : ""), Result.INFO, WHERE));
            } else if (added.after() == 0) {
                checks.add(new Check("Final premium with " + added.rider(), "",
                        "rider premium is ₹" + added.premium() + "; the card shows only a rounded investment to add it to", Result.INFO, WHERE));
            } else {
                checks.add(Check.amount("Final premium with " + added.rider() + " (" + added.before() + " + " + added.premium() + ")",
                        added.before() + added.premium(), added.after(), 0, WHERE));
            }
        }
        return checks;
    }
}
