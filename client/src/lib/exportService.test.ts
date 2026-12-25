import { describe, it, expect, vi } from "vitest";
import {
  exportAsMarkdown,
  exportAsPlainText,
  exportAsHTML,
  exportAsJSON,
  exportNotesAsMarkdown,
  exportNotesAsPlainText,
  exportNotesAsJSON,
  exportNotesAsCSV,
  exportAsPDF,
  exportNotesAsPDF,
  countPdfUnsupported,
  createBackup,
  getFileExtension,
  exportFilename,
  getMimeType,
  Note,
  Folder,
} from "./exportService";
import { nanoid } from "nanoid";

describe("Export Service", () => {
  const testNote: Note = {
    id: nanoid(),
    title: "Test Note",
    content: "This is test content\nWith multiple lines",
    folderId: "folder-1",
    tags: ["test", "sample"],
    createdAt: 1000000000,
    updatedAt: 1000000001,
    isEncrypted: false,
  };

  const testNotes: Note[] = [
    testNote,
    {
      id: nanoid(),
      title: "Another Note",
      content: "More content here",
      folderId: "folder-1",
      tags: ["another"],
      createdAt: 1000000002,
      updatedAt: 1000000003,
      isEncrypted: false,
    },
  ];

  const testFolder: Folder = {
    id: "folder-1",
    name: "Test Folder",
    parentId: null,
    createdAt: 1000000000,
    updatedAt: 1000000001,
  };

  describe("Markdown Export", () => {
    it("should export note as markdown", () => {
      const markdown = exportAsMarkdown(testNote);

      expect(markdown).toContain(`# ${testNote.title}`);
      expect(markdown).toContain(testNote.content);
      expect(markdown).toContain("test");
      expect(markdown).toContain("sample");
    });

    it("should export multiple notes as markdown", () => {
      const markdown = exportNotesAsMarkdown(testNotes);

      expect(markdown).toContain(testNotes[0].title);
      expect(markdown).toContain(testNotes[1].title);
      expect(markdown).toContain("---");
    });

    it("should include timestamps in markdown", () => {
      const markdown = exportAsMarkdown(testNote);

      expect(markdown).toContain("Created:");
      expect(markdown).toContain("Updated:");
    });
  });

  describe("Plain Text Export", () => {
    it("should export note as plain text", () => {
      const plainText = exportAsPlainText(testNote);

      expect(plainText).toContain(testNote.title);
      expect(plainText).toContain(testNote.content);
      expect(plainText).toContain("=".repeat(testNote.title.length));
    });

    it("should export multiple notes as plain text", () => {
      const plainText = exportNotesAsPlainText(testNotes);

      expect(plainText).toContain(testNotes[0].title);
      expect(plainText).toContain(testNotes[1].title);
    });
  });

  describe("HTML Export", () => {
    it("should export note as valid HTML", () => {
      const html = exportAsHTML(testNote);

      expect(html).toContain("<!DOCTYPE html>");
      expect(html).toContain(`<title>${testNote.title}</title>`);
      expect(html).toContain("<h1>");
      expect(html).toContain("</html>");
    });

    it("escapes tags, which are as free-form as the title", () => {
      const html = exportAsHTML({
        ...testNote,
        tags: ["<script>alert(1)</script>", 'a"b'],
      });

      expect(html).not.toContain("<script>alert(1)</script>");
      expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
      expect(html).toContain("a&quot;b");
    });

    it("should escape HTML special characters", () => {
      const noteWithSpecialChars: Note = {
        ...testNote,
        title: 'Test & <Special> "Characters"',
      };
      const html = exportAsHTML(noteWithSpecialChars);

      expect(html).toContain("&amp;");
      expect(html).toContain("&lt;");
      expect(html).toContain("&gt;");
      expect(html).toContain("&quot;");
    });

    it("should include CSS styling", () => {
      const html = exportAsHTML(testNote);

      expect(html).toContain("<style>");
      expect(html).toContain("font-family");
      expect(html).toContain("</style>");
    });
  });

  describe("JSON Export", () => {
    it("should export note as valid JSON", () => {
      const json = exportAsJSON(testNote);
      const parsed = JSON.parse(json);

      expect(parsed.title).toBe(testNote.title);
      expect(parsed.content).toBe(testNote.content);
      expect(parsed.tags).toEqual(testNote.tags);
    });

    it("should export multiple notes as JSON array", () => {
      const json = exportNotesAsJSON(testNotes);
      const parsed = JSON.parse(json);

      expect(Array.isArray(parsed)).toBe(true);
      expect(parsed.length).toBe(testNotes.length);
    });
  });

  describe("CSV Export", () => {
    it("should export notes as CSV", () => {
      const csv = exportNotesAsCSV(testNotes);
      const lines = csv.split("\n");

      expect(lines[0]).toContain("Title");
      expect(lines[0]).toContain("Content");
      expect(lines[0]).toContain("Tags");
      expect(lines.length).toBe(testNotes.length + 1); // +1 for header
    });

    it("should properly escape CSV values", () => {
      const noteWithCommas: Note = {
        ...testNote,
        title: "Title with, commas",
        content: 'Content with "quotes"',
      };
      const csv = exportNotesAsCSV([noteWithCommas]);

      expect(csv).toContain('"Title with, commas"');
      expect(csv).toContain('""quotes""');
    });

    it("should handle multiline content in CSV", () => {
      const noteWithNewlines: Note = {
        ...testNote,
        content: "Line 1\nLine 2\nLine 3",
      };
      const csv = exportNotesAsCSV([noteWithNewlines]);

      // Newlines should be converted to spaces
      expect(csv).toContain("Line 1 Line 2 Line 3");
    });
  });

  describe("PDF Export", () => {
    const readHeader = async (blob: Blob) =>
      new TextDecoder().decode(await blob.slice(0, 5).arrayBuffer());

    it("should produce a real PDF file", async () => {
      const blob = await exportAsPDF(testNote);

      expect(blob.type).toBe("application/pdf");
      expect(await readHeader(blob)).toBe("%PDF-");
      expect(blob.size).toBeGreaterThan(500);
    });

    it("should export multiple notes into one PDF", async () => {
      const single = await exportAsPDF(testNote);
      const many = await exportNotesAsPDF(testNotes);

      expect(await readHeader(many)).toBe("%PDF-");
      // One page per note, so two notes must not fit in a one-note document.
      expect(many.size).toBeGreaterThan(single.size);
    });

    it("should handle a note with no title, tags or content", async () => {
      const empty: Note = {
        ...testNote,
        title: "",
        content: "",
        tags: [],
      };

      const blob = await exportAsPDF(empty);
      expect(await readHeader(blob)).toBe("%PDF-");
    });

    it("should not throw on content long enough to paginate", async () => {
      const long: Note = {
        ...testNote,
        content: Array.from(
          { length: 400 },
          (_, i) => `Line ${i} of a long note`
        ).join("\n"),
      };

      const blob = await exportAsPDF(long);
      expect(await readHeader(blob)).toBe("%PDF-");
      expect(blob.size).toBeGreaterThan((await exportAsPDF(testNote)).size);
    });

    // Non-Windows-1252 text would garble the whole line.
    const pdfSource = async (blob: Blob) =>
      new TextDecoder("latin1").decode(await blob.arrayBuffer());

    it("keeps the readable words on a line that also holds characters the font cannot draw", async () => {
      const note: Note = {
        ...testNote,
        content: "caf\u00e9 \u65e5\u672c\u8a9e \ud83d\ude00 end",
      };

      const source = await pdfSource(await exportAsPDF(note));

      expect(source).toContain("(caf\u00e9 ??? ? end) Tj");
      expect(source).not.toContain("\u0000");
    });

    it("leaves the line breaks of ordinary content alone", async () => {
      const note: Note = { ...testNote, content: "line one\r\nline two" };

      const source = await pdfSource(await exportAsPDF(note));

      expect(source).toContain("(line one) Tj");
      expect(source).toContain("(line two) Tj");
      expect(source).not.toContain("?");
    });

    it("does not garble the title, tags or dates either", async () => {
      const locale = vi
        .spyOn(Date.prototype, "toLocaleString")
        .mockReturnValue("\u0661\u0661/\u0661\u0662/\u0662\u0660\u0662\u0666");
      try {
        const note: Note = {
          ...testNote,
          title: "\u041f\u0440\u0438\u0432\u0435\u0442 plan",
          tags: ["caf\u00e9", "\u2713 done"],
        };

        const source = await pdfSource(await exportAsPDF(note));

        expect(source).toContain("(?????? plan) Tj");
        expect(source).toContain("Tags: caf\u00e9, ? done");
        expect(source).toContain("Created: ??/??/????");
        expect(source).not.toContain("\u0000");
      } finally {
        locale.mockRestore();
      }
    });

    it("counts what a PDF cannot draw, and nothing it can", () => {
      expect(
        countPdfUnsupported({
          ...testNote,
          title: "\u0451",
          tags: ["ok"],
          content:
            "\u65e5\u672c\u8a9e\ud83d\ude00 and \u201cquotes\u201d \u20ac \u2026 \u00e9",
        })
      ).toBe(5);
      expect(
        countPdfUnsupported({
          ...testNote,
          content:
            "plain \u201csmart\u201d \u2013 \u2022 \u20ac caf\u00e9\ttab\r",
        })
      ).toBe(0);
    });

    it("should map pdf to the right extension and MIME type", () => {
      expect(getFileExtension("pdf")).toBe("pdf");
      expect(getMimeType("pdf")).toBe("application/pdf");
    });
  });

  describe("Backup Creation", () => {
    it("should create a valid backup", () => {
      const backup = createBackup(testNotes, [testFolder]);
      const parsed = JSON.parse(backup);

      expect(parsed.version).toBe("1.0");
      expect(parsed.exportDate).toBeDefined();
      expect(parsed.notes).toEqual(testNotes);
      expect(parsed.folders).toEqual([testFolder]);
    });

    it("should include export date in backup", () => {
      const backup = createBackup(testNotes, [testFolder]);
      const parsed = JSON.parse(backup);

      expect(new Date(parsed.exportDate).getTime()).toBeLessThanOrEqual(
        Date.now()
      );
    });
  });

  describe("File Extension Mapping", () => {
    it("should return correct file extensions", () => {
      expect(getFileExtension("markdown")).toBe("md");
      expect(getFileExtension("plaintext")).toBe("txt");
      expect(getFileExtension("html")).toBe("html");
      expect(getFileExtension("json")).toBe("json");
      expect(getFileExtension("csv")).toBe("csv");
    });

    it("should return default extension for unknown format", () => {
      expect(getFileExtension("unknown")).toBe("txt");
    });
  });

  describe("MIME Type Mapping", () => {
    it("should return correct MIME types", () => {
      expect(getMimeType("markdown")).toBe("text/markdown");
      expect(getMimeType("plaintext")).toBe("text/plain");
      expect(getMimeType("html")).toBe("text/html");
      expect(getMimeType("json")).toBe("application/json");
      expect(getMimeType("csv")).toBe("text/csv");
    });

    it("should return default MIME type for unknown format", () => {
      expect(getMimeType("unknown")).toBe("text/plain");
    });
  });
});

describe("exportFilename", () => {
  it("does not cut an emoji in half at the length limit", () => {
    for (const pad of [98, 99, 100]) {
      const name = exportFilename(
        "a".repeat(pad) + "😀" + "b".repeat(10),
        "md"
      );
      expect(name).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
      expect(Buffer.from(name).toString()).toBe(name);
    }
  });

  it("falls back to note for a blank or whitespace-only title", () => {
    expect(exportFilename("", "md")).toBe("note.md");
    expect(exportFilename("   ", "md")).toBe("note.md");
    expect(exportFilename("...", "txt")).toBe("note.txt");
  });
  it("replaces path separators and reserved characters", () => {
    expect(exportFilename("a/b\\c:d*e?", "md")).toBe("a b c d e.md");
    expect(exportFilename("../../etc/passwd", "md")).toBe("etc passwd.md");
  });
  it("trims, caps the length and drops a trailing dot", () => {
    expect(exportFilename("  Plan. ", "html")).toBe("Plan.html");
    const long = exportFilename("x".repeat(500), "md");
    expect(long).toBe(`${"x".repeat(100)}.md`);
  });
  it("keeps ordinary titles as they are", () => {
    expect(exportFilename("Meeting notes 2026", "md")).toBe(
      "Meeting notes 2026.md"
    );
  });
});

describe("an untitled note's text exports", () => {
  const base: Note = {
    id: "n",
    title: "",
    content: "body",
    folderId: "f",
    tags: [],
    createdAt: 1,
    updatedAt: 2,
    isEncrypted: false,
  };

  it("names a blank title Untitled in Markdown, text and HTML", () => {
    for (const title of ["", "   "]) {
      const note = { ...base, title };
      expect(exportAsMarkdown(note).startsWith("# Untitled\n")).toBe(true);
      expect(exportAsPlainText(note).startsWith("Untitled\n========\n")).toBe(
        true
      );
      const html = exportAsHTML(note);
      expect(html).toContain("<title>Untitled</title>");
      expect(html).toContain("<h1>Untitled</h1>");
    }
  });

  it("leaves a real title as it was", () => {
    const note = { ...base, title: "Plan" };
    expect(exportAsMarkdown(note).startsWith("# Plan\n")).toBe(true);
    expect(exportAsPlainText(note).startsWith("Plan\n====\n")).toBe(true);
  });
});
