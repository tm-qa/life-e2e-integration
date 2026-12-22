package com.turtlemint.life.bi;

import com.turtlemint.life.bi.BiVerifier.Check;
import com.turtlemint.life.bi.BiVerifier.Result;
import com.turtlemint.life.core.Text;
import com.turtlemint.life.data.Quote;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** The premium box of the View Details page must show what the quotes page showed. One rupee of rounding is a WARN. */
public final class DetailsVerifier {
    private static final String WHERE = "View Details";

    private DetailsVerifier() {
    }

    /** box: its lines from top to bottom, e.g. "Policy Term" -> "29 yrs", "Critical Illness Benefit" -> "₹ 527". */
    public static List<Check> verify(Map<String, String> box, Quote quote) {
        List<Check> checks = new ArrayList<>();
        if (quote.policyTerm() > 0) {
            checks.add(years("Policy term", quote.policyTerm(), box.get("Policy Term")));
        }
        checks.add(years("Premium payment term", quote.payTerm(), box.get("Premium Payment Term")));

        long riders = 0;
        for (Quote.Rider rider : quote.riders()) {
            String shown = box.entrySet().stream().filter(line -> Text.same(line.getKey(), rider.name())).map(Map.Entry::getValue).findFirst().orElse(null);
            riders += rider.premium();
            if (shown != null && shown.isEmpty()) {
                checks.add(new Check(rider.name(), "", "listed, but the site shows no premium for it", Result.INFO, WHERE));
            } else {
                checks.add(amount(rider.name() + " premium", rider.premium(), shown, 0));
            }
        }
        if (!quote.investment() && allRidersHaveAPrice(box)) {
            checks.add(amount("Base premium", quote.premium() - riders, box.get("Base Premium"), 0));
        }
        String total = box.entrySet().stream().filter(line -> line.getKey().toLowerCase().startsWith("total premium"))
                .map(Map.Entry::getValue).findFirst().orElse(null);
        // Investment cards show "₹ 1.00 L" and leave the riders out of it.
        long expected = quote.investment() && total != null && Text.digits(total) > quote.premium() + quote.premiumRounding()
                ? quote.premium() + riders : quote.premium();
        checks.add(amount("Total premium", expected, total, quote.investment() ? quote.premiumRounding() : 0));
        return checks;
    }

    private static Check years(String field, int expected, String shown) {
        boolean same = shown != null && Text.digits(shown) == expected;
        return new Check(field, String.valueOf(expected), shown == null ? "nothing" : shown, same ? Result.PASS : Result.FAIL, WHERE);
    }

    private static Check amount(String field, long expected, String shown, long displayRounding) {
        if (shown == null || shown.isEmpty()) {
            return new Check(field, String.valueOf(expected), "nothing", Result.FAIL, WHERE);
        }
        return Check.amount(field, expected, Text.digits(shown), displayRounding, WHERE);
    }

    private static boolean allRidersHaveAPrice(Map<String, String> box) {
        boolean inRiders = false;
        for (Map.Entry<String, String> line : box.entrySet()) {
            if (line.getKey().toLowerCase().startsWith("total")) {
                inRiders = false;
            }
            if (inRiders && line.getValue().isEmpty()) {
                return false;
            }
            inRiders |= line.getKey().startsWith("Riders");
        }
        return true;
    }
}
