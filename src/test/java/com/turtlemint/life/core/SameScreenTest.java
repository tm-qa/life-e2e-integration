package com.turtlemint.life.core;

import org.testng.Assert;
import org.testng.annotations.Test;

import java.awt.Color;
import java.awt.image.BufferedImage;

/** A step that leaves the screen as it was gets no second picture; any visible change keeps it (no browser). */
public class SameScreenTest {
    private static BufferedImage page(int boxes) {
        BufferedImage image = new BufferedImage(400, 300, BufferedImage.TYPE_INT_RGB);
        var pen = image.createGraphics();
        pen.setColor(Color.WHITE);
        pen.fillRect(0, 0, 400, 300);
        pen.setColor(Color.DARK_GRAY);
        for (int i = 0; i < boxes; i++) {
            pen.fillRect(10 + i * 30, 10, 20, 20); // e.g. a toggle or a badge appearing
        }
        pen.dispose();
        return image;
    }

    @Test
    public void sameScreen() {
        Assert.assertTrue(Steps.sameScreen(page(3), page(3)));
    }

    @Test
    public void smallChangeIsKept() {
        Assert.assertFalse(Steps.sameScreen(page(3), page(6))); // three boxes = 1,200 pixels, e.g. a premium changing
    }

    @Test
    public void aFewPixelsAreTheSameScreen() {
        Assert.assertTrue(Steps.sameScreen(page(3), page(4))); // one 20x20 box = 400 pixels, e.g. a clock in the header
    }

    @Test
    public void otherSizeIsKept() {
        Assert.assertFalse(Steps.sameScreen(page(3), new BufferedImage(400, 600, BufferedImage.TYPE_INT_RGB)));
        Assert.assertFalse(Steps.sameScreen(null, page(3)));
    }
}
