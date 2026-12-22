package com.turtlemint.life.data;

import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.Font;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Reads the TestCases sheet and writes the results workbook. The input file is never changed. */
public final class TestSheet {
    private TestSheet() {
    }

    /** Rows of this insurer: Run = Y, or just the given case (whatever its Run value). */
    public static List<TestCase> read(Path file, Insurer insurer, String onlyCase) {
        List<TestCase> all = readAll(file);
        List<TestCase> selected = all.stream()
                .filter(c -> c.insurer() == insurer)
                .filter(c -> onlyCase.isEmpty() ? c.is("Run", "Y") || c.is("Run", "Yes") : c.is("TC_No", onlyCase))
                .toList();
        selected.forEach(c -> {
            c.addons(); // a wrong Addons or Functionality value stops the run before a browser opens
            c.features();
        });
        if (selected.isEmpty()) {
            throw new IllegalStateException("No rows to run in " + file + " for insurer=" + insurer
                    + (onlyCase.isEmpty() ? " with Run = Y" : ", case=" + onlyCase));
        }
        return selected;
    }

    static List<TestCase> readAll(Path file) {
        return table(file, "TestCases").stream().map(TestCase::new).filter(c -> !c.id().isEmpty()).toList();
    }

    /** The rows below the header line, as column name -> value. */
    static List<Map<String, String>> table(Path file, String sheetName) {
        DataFormatter text = new DataFormatter();
        try (InputStream in = Files.newInputStream(file); Workbook book = WorkbookFactory.create(in)) {
            Sheet sheet = book.getSheet(sheetName);
            if (sheet == null) {
                throw new IllegalStateException(file + " has no sheet named " + sheetName);
            }
            List<String> headers = new ArrayList<>();
            for (Cell cell : sheet.getRow(0)) {
                headers.add(text.formatCellValue(cell).trim());
            }
            List<Map<String, String>> rows = new ArrayList<>();
            for (int r = 1; r <= sheet.getLastRowNum(); r++) {
                Row row = sheet.getRow(r);
                if (row == null) {
                    continue;
                }
                Map<String, String> values = new LinkedHashMap<>();
                for (int c = 0; c < headers.size(); c++) {
                    values.put(headers.get(c), valueOf(row.getCell(c), text));
                }
                rows.add(values);
            }
            return rows;
        } catch (IOException e) {
            throw new IllegalStateException("Cannot read " + file, e);
        }
    }

    /** A real Excel date would otherwise come in the format of the computer, e.g. 6/15/90. */
    private static String valueOf(Cell cell, DataFormatter text) {
        if (cell != null && cell.getCellType() == CellType.NUMERIC && DateUtil.isCellDateFormatted(cell)) {
            return cell.getLocalDateTimeCellValue().format(DateTimeFormatter.ofPattern("dd/MM/yyyy"));
        }
        return text.formatCellValue(cell);
    }

    /** One line per case; columns are the keys of the first row. */
    public static void writeResults(Path file, List<Map<String, String>> rows) {
        if (rows.isEmpty()) {
            return;
        }
        try (Workbook book = new XSSFWorkbook()) {
            Sheet sheet = book.createSheet("Results");
            CellStyle bold = book.createCellStyle();
            Font font = book.createFont();
            font.setBold(true);
            bold.setFont(font);
            List<String> columns = new ArrayList<>(rows.get(0).keySet());
            Row header = sheet.createRow(0);
            for (int c = 0; c < columns.size(); c++) {
                Cell cell = header.createCell(c);
                cell.setCellValue(columns.get(c));
                cell.setCellStyle(bold);
                sheet.setColumnWidth(c, 22 * 256);
            }
            for (int r = 0; r < rows.size(); r++) {
                Row row = sheet.createRow(r + 1);
                for (int c = 0; c < columns.size(); c++) {
                    row.createCell(c).setCellValue(rows.get(r).getOrDefault(columns.get(c), ""));
                }
            }
            sheet.createFreezePane(1, 1);
            Files.createDirectories(file.toAbsolutePath().getParent());
            try (OutputStream out = Files.newOutputStream(file)) {
                book.write(out);
            }
        } catch (IOException e) {
            throw new IllegalStateException("Cannot write " + file + " (is it open in Excel?)", e);
        }
    }
}
