package com.turtlemint.life.pages;

import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.TimeoutError;
import com.microsoft.playwright.options.SelectOption;
import com.turtlemint.life.core.Text;
import com.turtlemint.life.core.Waits;
import com.turtlemint.life.data.TestCase;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.TextStyle;
import java.util.List;
import java.util.Locale;

/**
 * The profile steps of every category. A step is filled from what it shows: each label is looked up in
 * {@link ProfileFields}, and the value is set according to the kind of field (radio, list, date or text).
 * An empty sheet value keeps what the site has filled in.
 */
public final class ProfilePage {
    private static final String LABEL = "//div[contains(@class,'styledLabel')]";

    private final Page page;

    public ProfilePage(Page page) {
        this.page = page;
    }

    /** Heading of the step now open, e.g. "Suitability Questions". */
    public String heading() {
        Locator heading = page.locator("[class*='slideHeader']").first();
        heading.waitFor();
        return Text.squash(heading.innerText());
    }

    public boolean isFinished() {
        return page.url().contains("/results/");
    }

    public void fillStep(TestCase data) {
        String step = heading();
        // Some categories hide a question instead of asking it, e.g. "proposer & insured" for a child.
        Locator visible = page.locator(LABEL).locator("visible=true");
        visible.first().waitFor();
        List<String> labels = visible.allInnerTexts().stream().map(Text::squash).toList();
        for (int i = 0; i < labels.size(); i++) {
            String label = labels.get(i);
            String value = data.get(ProfileFields.column(step, label));
            Locator field = visible.nth(i).locator("xpath=ancestor::div[2]");
            if (!value.isEmpty()) {
                try {
                    set(field, label, value);
                } catch (TimeoutError e) {
                    throw new AssertionError("Could not set '" + label + "' to '" + value + "': " + e.getMessage(), e);
                }
            }
        }
    }

    /** Next or Submit, until the following step (or the quotes) is open and stays open. */
    public void next() {
        String from = page.url();
        Locator button = page.locator("//button[normalize-space(.)='Next' or normalize-space(.)='Submit']").last();
        for (int attempt = 1; attempt <= 3; attempt++) {
            if (!button.isEnabled()) {
                page.waitForTimeout(1_500); // the pincode is looked up in the background
            }
            if (!button.isEnabled()) {
                break;
            }
            button.click();
            try {
                page.waitForCondition(() -> !page.url().equals(from), new Page.WaitForConditionOptions().setTimeout(15_000));
                page.waitForTimeout(700);
                if (!page.url().equals(from)) {
                    return;
                }
            } catch (TimeoutError e) {
                // still on the same step
            }
        }
        throw new AssertionError("The site does not go on after '" + heading() + "'. Fields: "
                + page.locator(LABEL + "/ancestor::div[2]").allInnerTexts().stream().map(Text::squash).toList()
                + ". An empty field needs its column in the sheet");
    }

    private void set(Locator field, String label, String value) {
        Locator list = field.locator("div[tabindex='0'][name]");
        if (list.count() > 0) {
            chooseFromList(list, label, value);
        } else if (field.getByPlaceholder("Enter Date").count() > 0) {
            pickDate(field.getByPlaceholder("Enter Date"), label, value);
        } else if (field.locator("label").count() > 0) {
            chooseRadio(field, label, value);
        } else {
            type(field, label, value);
        }
    }

    private void chooseRadio(Locator field, String label, String value) {
        Locator option = field.locator("//label[" + Text.xpathSame(".", value) + "]");
        if (option.count() == 0) {
            throw new AssertionError(label + " has no '" + value + "'. Choices: " + field.locator("label").allInnerTexts());
        }
        option.click();
    }

    private void type(Locator field, String label, String value) {
        Locator input = field.locator("input");
        boolean amount = label.equals("Amount") || label.contains("Cover") || label.contains("Sum Assured");
        String text = amount ? String.valueOf(label.contains("Sum Assured") ? Text.cover(value) : Text.amount(value))
                : label.equals("Pincode") ? String.valueOf(Text.digits(value)) : value;
        input.fill("");
        input.pressSequentially(text);
        String shown = input.inputValue();
        if (!(amount ? String.valueOf(Text.digits(shown)) : shown).equals(text)) {
            throw new AssertionError(label + " shows '" + shown + "' after typing '" + text + "'");
        }
        if (label.equals("Pincode")) {
            waitForCity(field, value);
        }
    }

    /** The city appears beside the pincode once it is looked up; going on earlier brings the page back here. */
    private void waitForCity(Locator field, String pincode) {
        try {
            page.waitForCondition(() -> {
                String text = Text.squash(field.innerText()).replace("Pincode", "").trim();
                return !text.isEmpty() && !text.startsWith("Please");
            });
        } catch (TimeoutError e) {
            throw new AssertionError("No city found for pincode " + pincode);
        }
    }

    /** The field ignores typing, so use the calendar's year and month lists. */
    private void pickDate(Locator input, String label, String fromSheet) {
        if (!input.isEnabled()) {
            throw new AssertionError(label + " cannot be filled for this case: leave its column empty");
        }
        LocalDate date = Text.date(fromSheet);
        String value = date.format(DateTimeFormatter.ofPattern("dd/MM/yyyy"));
        if (input.inputValue().equals(value)) {
            return;
        }
        input.click();
        Locator calendar = page.locator(".react-datepicker");
        Locator years = calendar.locator("select").nth(0);
        String year = String.valueOf(date.getYear());
        List<String> allowed = years.locator("option").allInnerTexts();
        if (!allowed.contains(year)) {
            throw new AssertionError(label + " " + value + " is not allowed: years " + allowed.get(0) + " to " + allowed.get(allowed.size() - 1));
        }
        years.selectOption(new SelectOption().setLabel(year));
        calendar.locator("select").nth(1).selectOption(
                new SelectOption().setLabel(date.getMonth().getDisplayName(TextStyle.SHORT, Locale.ENGLISH)));
        calendar.locator(String.format(".react-datepicker__day--%03d:not(.react-datepicker__day--outside-month)",
                date.getDayOfMonth())).click();
        if (!input.inputValue().equals(value)) {
            throw new AssertionError(label + " shows '" + input.inputValue() + "', the sheet has '" + value + "' (is the age allowed?)");
        }
    }

    /** "10" in the sheet also finds "10 years" or "10 lakhs". */
    private void chooseFromList(Locator list, String label, String value) {
        Locator option = list.locator("//li[" + Text.xpathSame(".", value) + "]");
        // The list can fold itself while the step is still rendering, so open it again if the click misses.
        for (int attempt = 1; ; attempt++) {
            if (list.locator("li").count() == 0) {
                list.click();
            }
            if (Waits.appears(list.locator("li").first(), 3_000)) {
                List<String> choices = list.locator("li").allInnerTexts();
                if (option.count() == 0 && !choices.isEmpty()) {
                    throw new AssertionError(label + " has no '" + value + "'. Choices: "
                            + (choices.size() > 12 ? choices.get(0) + " ... " + choices.get(choices.size() - 1) : choices));
                }
            }
            try {
                option.first().click(new Locator.ClickOptions().setTimeout(3_000));
                break;
            } catch (TimeoutError e) {
                if (attempt == 4) {
                    throw e;
                }
            }
        }
        page.waitForCondition(() -> list.locator("li").count() == 0);
        String chosen = Text.squash(list.innerText());
        if (!Text.same(chosen, value)) {
            throw new AssertionError(label + " shows '" + chosen + "' after choosing '" + value + "'");
        }
    }
}
