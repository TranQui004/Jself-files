import { unzipSync } from "fflate";

const MAX_SHEET_ROWS = 500;
const MAX_SHEET_COLS = 40;
const MAX_CSV_ROWS = 500;

export interface DocxRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

export type DocxBlock =
  | { type: "heading"; level: number; text: string }
  | { type: "paragraph"; runs: DocxRun[] }
  | { type: "table"; rows: string[][] };

export interface ParsedSheet {
  name: string;
  rows: string[][];
  truncated: boolean;
}

export interface ParsedSlide {
  slideNumber: number;
  lines: string[];
}

export interface ParsedCsv {
  rows: string[][];
  truncated: boolean;
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function parseXml(xml: string): Document {
  return new DOMParser().parseFromString(xml, "application/xml");
}

function byLocalName(parent: Element | Document, name: string): Element[] {
  const all = parent.getElementsByTagName("*");
  const out: Element[] = [];
  for (let i = 0; i < all.length; i++) {
    if (all[i].localName === name) out.push(all[i]);
  }
  return out;
}

function directChildren(parent: Element, name: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    if (parent.children[i].localName === name) out.push(parent.children[i]);
  }
  return out;
}

function firstChild(parent: Element, name: string): Element | null {
  for (let i = 0; i < parent.children.length; i++) {
    if (parent.children[i].localName === name) return parent.children[i];
  }
  return null;
}

function extractParagraphRuns(pEl: Element): DocxRun[] {
  const runs: DocxRun[] = [];
  for (const child of Array.from(pEl.children)) {
    if (child.localName === "r") {
      const rPr = firstChild(child, "rPr");
      const bold = rPr ? Boolean(firstChild(rPr, "b")) : false;
      const italic = rPr ? Boolean(firstChild(rPr, "i")) : false;
      let text = "";
      for (const rChild of Array.from(child.children)) {
        if (rChild.localName === "t") text += rChild.textContent ?? "";
        else if (rChild.localName === "tab") text += "\t";
        else if (rChild.localName === "br") text += "\n";
      }
      if (text) runs.push({ text, bold, italic });
    } else if (child.localName === "hyperlink") {
      runs.push(...extractParagraphRuns(child));
    }
  }
  return runs;
}

export function parseDocx(buffer: ArrayBuffer): DocxBlock[] {
  const files = unzipSync(new Uint8Array(buffer));
  const docBytes = files["word/document.xml"];
  if (!docBytes) {
    throw new Error("Invalid .docx file (missing word/document.xml).");
  }
  const xml = parseXml(decodeUtf8(docBytes));
  const body = byLocalName(xml, "body")[0];
  if (!body) return [];

  const blocks: DocxBlock[] = [];
  for (const el of Array.from(body.children)) {
    if (el.localName === "p") {
      const pPr = firstChild(el, "pPr");
      const pStyle = pPr ? firstChild(pPr, "pStyle") : null;
      const styleVal = pStyle?.getAttribute("w:val") || pStyle?.getAttribute("val") || "";
      const runs = extractParagraphRuns(el);
      const plain = runs.map((r) => r.text).join("").trim();
      if (!plain) continue;

      const headingMatch = /^(?:Heading|Title)(\d?)$/i.exec(styleVal);
      if (headingMatch) {
        const level = headingMatch[1]
          ? Math.min(6, Math.max(1, Number(headingMatch[1])))
          : styleVal.toLowerCase() === "title"
            ? 1
            : 2;
        blocks.push({ type: "heading", level, text: plain });
      } else {
        blocks.push({ type: "paragraph", runs });
      }
    } else if (el.localName === "tbl") {
      const rows: string[][] = [];
      for (const tr of directChildren(el, "tr")) {
        const cells = directChildren(tr, "tc").map((tc) =>
          directChildren(tc, "p")
            .map((p) =>
              extractParagraphRuns(p)
                .map((r) => r.text)
                .join("")
                .trim(),
            )
            .filter(Boolean)
            .join("\n"),
        );
        if (cells.length > 0) rows.push(cells);
      }
      if (rows.length > 0) blocks.push({ type: "table", rows });
    }
  }
  return blocks;
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[^A-Za-z]/g, "").toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

export function parseXlsx(buffer: ArrayBuffer): ParsedSheet[] {
  const files = unzipSync(new Uint8Array(buffer));

  // Shared strings
  const sharedStrings: string[] = [];
  const ssBytes = files["xl/sharedStrings.xml"];
  if (ssBytes) {
    const ssDoc = parseXml(decodeUtf8(ssBytes));
    for (const si of byLocalName(ssDoc, "si")) {
      const text = byLocalName(si, "t")
        .map((t) => t.textContent ?? "")
        .join("");
      sharedStrings.push(text);
    }
  }

  // Sheet names from workbook.xml
  const sheetNames: string[] = [];
  const wbBytes = files["xl/workbook.xml"];
  if (wbBytes) {
    const wbDoc = parseXml(decodeUtf8(wbBytes));
    for (const sheet of byLocalName(wbDoc, "sheet")) {
      sheetNames.push(sheet.getAttribute("name") || `Sheet ${sheetNames.length + 1}`);
    }
  }

  const sheetPaths = Object.keys(files)
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort((a, b) => {
      const na = Number(/sheet(\d+)\.xml/i.exec(a)?.[1] ?? 0);
      const nb = Number(/sheet(\d+)\.xml/i.exec(b)?.[1] ?? 0);
      return na - nb;
    });

  if (sheetPaths.length === 0) {
    throw new Error("Invalid .xlsx file (no worksheets found).");
  }

  return sheetPaths.map((sheetPath, idx) => {
    const doc = parseXml(decodeUtf8(files[sheetPath]));
    const rowEls = byLocalName(doc, "row");
    const truncated = rowEls.length > MAX_SHEET_ROWS;
    const rows: string[][] = [];
    let maxColSeen = 0;

    for (let r = 0; r < Math.min(rowEls.length, MAX_SHEET_ROWS); r++) {
      const cEls = directChildren(rowEls[r], "c");
      const rowArr: string[] = [];
      for (const cEl of cEls) {
        const ref = cEl.getAttribute("r") || "";
        const colIdx = ref ? colRefToIndex(ref) : rowArr.length;
        if (colIdx >= MAX_SHEET_COLS) continue;
        const type = cEl.getAttribute("t") || "";
        let value = "";
        if (type === "s") {
          const v = firstChild(cEl, "v")?.textContent ?? "";
          const si = Number(v);
          value = Number.isInteger(si) ? sharedStrings[si] ?? "" : "";
        } else if (type === "inlineStr") {
          const isEl = firstChild(cEl, "is");
          value = isEl
            ? byLocalName(isEl, "t")
                .map((t) => t.textContent ?? "")
                .join("")
            : "";
        } else if (type === "b") {
          value = firstChild(cEl, "v")?.textContent === "1" ? "TRUE" : "FALSE";
        } else {
          value = firstChild(cEl, "v")?.textContent ?? "";
        }
        rowArr[colIdx] = value;
        if (colIdx + 1 > maxColSeen) maxColSeen = colIdx + 1;
      }
      rows.push(rowArr);
    }

    // Pad rows to consistent width
    const width = Math.min(MAX_SHEET_COLS, maxColSeen);
    const normalized = rows.map((row) => {
      const out = new Array<string>(width).fill("");
      for (let c = 0; c < Math.min(width, row.length); c++) {
        out[c] = row[c] ?? "";
      }
      return out;
    });

    return {
      name: sheetNames[idx] || `Sheet ${idx + 1}`,
      rows: normalized,
      truncated,
    };
  });
}

export function parsePptx(buffer: ArrayBuffer): ParsedSlide[] {
  const files = unzipSync(new Uint8Array(buffer));
  const slidePaths = Object.keys(files)
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
    .sort((a, b) => {
      const na = Number(/slide(\d+)\.xml/i.exec(a)?.[1] ?? 0);
      const nb = Number(/slide(\d+)\.xml/i.exec(b)?.[1] ?? 0);
      return na - nb;
    });

  if (slidePaths.length === 0) {
    throw new Error("Invalid .pptx file (no slides found).");
  }

  return slidePaths.map((slidePath, idx) => {
    const doc = parseXml(decodeUtf8(files[slidePath]));
    const lines = byLocalName(doc, "p")
      .map((p) =>
        byLocalName(p, "t")
          .map((t) => t.textContent ?? "")
          .join("")
          .trim(),
      )
      .filter(Boolean);
    return {
      slideNumber: idx + 1,
      lines,
    };
  });
}

export function parseCsv(text: string, delimiter = ","): ParsedCsv {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let truncated = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
        if (rows.length >= MAX_CSV_ROWS) {
          truncated = i < text.length - 1;
          break;
        }
      }
      row = [];
    } else {
      field += ch;
    }
  }

  if (!truncated && (field.length > 0 || row.length > 0)) {
    row.push(field);
    if (row.some((c) => c.length > 0)) {
      rows.push(row);
    }
  }

  return { rows, truncated };
}
