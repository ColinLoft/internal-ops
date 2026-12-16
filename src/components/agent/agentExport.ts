import { strToU8, zipSync } from 'fflate';
import type { Cell, DeckBlock, DocBlock, DocumentBlock, SheetBlock } from './agentTypes';

const xml = (value: string) => value.replace(/[<>&"']/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[char] as string));
// eslint-disable-next-line no-control-regex
const clean = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

export const fileName = (title: string, extension: string) =>
  `${(title.trim() || 'Flown Agent').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').slice(0, 80)}.${extension}`;

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Splits **bold** and *italic* into runs; everything else is plain text. */
export function runs(text: string): { text: string; bold?: boolean; italic?: boolean }[] {
  const out: { text: string; bold?: boolean; italic?: boolean }[] = [];
  const pattern = /\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|`([^`]+)`|\[([^\]]+)\]\([^)]+\)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match.index > last) out.push({ text: text.slice(last, match.index) });
    if (match[1]) out.push({ text: match[1], bold: true });
    else if (match[2]) out.push({ text: match[2], italic: true });
    else out.push({ text: match[3] ?? match[4] });
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out.filter((run) => run.text);
}

type DocLine = { kind: 'h1' | 'h2' | 'h3' | 'p' | 'bullet' | 'number' | 'quote'; text: string; n?: number } | { kind: 'table'; rows: string[][] };

export function parseDocLines(markdown: string): DocLine[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: DocLine[] = [];
  let number = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || /^```/.test(line) || /^(-{3,}|\*{3,})$/.test(line)) { number = 0; continue; }
    if (line.includes('|') && /^\|?\s*:?-{2,}/.test(lines[i + 1]?.trim() ?? '')) {
      const rows = [line];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(lines[i++].trim());
      i--;
      out.push({ kind: 'table', rows: rows.map((row) => row.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim())) });
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) { out.push({ kind: heading[1].length === 1 ? 'h1' : heading[1].length === 2 ? 'h2' : 'h3', text: heading[2] }); number = 0; continue; }
    const bullet = line.match(/^[-*+]\s+(?:\[[ xX]\]\s+)?(.*)$/);
    if (bullet) { out.push({ kind: 'bullet', text: bullet[1] }); continue; }
    const ordered = line.match(/^\d+[.)]\s+(.*)$/);
    if (ordered) { out.push({ kind: 'number', text: ordered[1], n: ++number }); continue; }
    if (line.startsWith('>')) { out.push({ kind: 'quote', text: line.replace(/^>\s?/, '') }); continue; }
    number = 0;
    out.push({ kind: 'p', text: line });
  }
  return out;
}

const docxRun = (run: { text: string; bold?: boolean; italic?: boolean }) =>
  `<w:r>${run.bold || run.italic ? `<w:rPr>${run.bold ? '<w:b/>' : ''}${run.italic ? '<w:i/>' : ''}</w:rPr>` : ''}<w:t xml:space="preserve">${xml(clean(run.text))}</w:t></w:r>`;
const docxPara = (text: string, style?: string, prefix = '') =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${prefix ? docxRun({ text: prefix }) : ''}${runs(text).map(docxRun).join('')}</w:p>`;
const docxTable = (rows: string[][]) => {
  const width = Math.max(...rows.map((row) => row.length));
  return `<w:tbl><w:tblPr><w:tblStyle w:val="FlownTable"/><w:tblW w:w="5000" w:type="pct"/></w:tblPr>${rows.map((row, r) =>
    `<w:tr>${Array.from({ length: width }, (_, c) => `<w:tc><w:p>${runs(row[c] ?? '').map((run) => docxRun(r === 0 ? { ...run, bold: true } : run)).join('')}</w:p></w:tc>`).join('')}</w:tr>`).join('')}</w:tbl><w:p/>`;
};

/** A real Word document, built from the markdown. */
export function buildDocx(block: DocBlock): Uint8Array {
  const body = [
    docxPara(block.title, 'Title'),
    ...parseDocLines(block.markdown).map((line) => {
      if (line.kind === 'table') return docxTable(line.rows);
      if (line.kind === 'h1') return docxPara(line.text, 'Heading1');
      if (line.kind === 'h2') return docxPara(line.text, 'Heading2');
      if (line.kind === 'h3') return docxPara(line.text, 'Heading3');
      if (line.kind === 'bullet') return docxPara(line.text, 'ListParagraph', '•\u00a0\u00a0');
      if (line.kind === 'number') return docxPara(line.text, 'ListParagraph', `${line.n}.\u00a0\u00a0`);
      if (line.kind === 'quote') return docxPara(line.text, 'Quote');
      return docxPara(line.text);
    }),
  ].join('');
  const style = (id: string, name: string, props: string, run: string) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr>${props}</w:pPr><w:rPr>${run}</w:rPr></w:style>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:color w:val="1F2933"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
${style('Title', 'Title', '<w:spacing w:after="280"/>', '<w:b/><w:sz w:val="44"/><w:color w:val="0F172A"/>')}
${style('Heading1', 'heading 1', '<w:keepNext/><w:spacing w:before="320" w:after="120"/><w:outlineLvl w:val="0"/>', '<w:b/><w:sz w:val="32"/><w:color w:val="1C58C6"/>')}
${style('Heading2', 'heading 2', '<w:keepNext/><w:spacing w:before="260" w:after="100"/><w:outlineLvl w:val="1"/>', '<w:b/><w:sz w:val="27"/><w:color w:val="0F172A"/>')}
${style('Heading3', 'heading 3', '<w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="2"/>', '<w:b/><w:sz w:val="23"/><w:color w:val="334155"/>')}
${style('ListParagraph', 'List Paragraph', '<w:spacing w:after="60"/><w:ind w:left="360" w:hanging="260"/>', '')}
${style('Quote', 'Quote', '<w:ind w:left="480"/>', '<w:i/><w:color w:val="475569"/>')}
<w:style w:type="table" w:styleId="FlownTable"><w:name w:val="Flown Table"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="D5DCE6"/><w:bottom w:val="single" w:sz="4" w:color="D5DCE6"/><w:insideH w:val="single" w:sz="4" w:color="D5DCE6"/></w:tblBorders><w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>`;
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/_rels/document.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
    'word/styles.xml': strToU8(styles),
    'word/document.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1300" w:right="1300" w:bottom="1300" w:left="1300" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`),
  });
}

const column = (index: number) => {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
};
const xlsxCell = (value: Cell, ref: string, header: boolean) => typeof value === 'number'
  ? `<c r="${ref}"${header ? ' s="1"' : ''}><v>${value}</v></c>`
  : `<c r="${ref}" t="inlineStr"${header ? ' s="1"' : ''}><is><t xml:space="preserve">${xml(clean(String(value)))}</t></is></c>`;

/** A real Excel workbook with a bold, frozen header row. */
export function buildXlsx(block: SheetBlock): Uint8Array {
  const all: Cell[][] = [block.columns, ...block.rows];
  const widths = block.columns.map((_, c) => Math.min(48, Math.max(10, ...all.map((row) => String(row[c] ?? '').length + 2))));
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${all.map((row, r) =>
    `<row r="${r + 1}">${row.map((value, c) => xlsxCell(value, `${column(c)}${r + 1}`, r === 0)).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const name = xml(block.title.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Sheet1');
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
    'xl/styles.xml': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>'),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
  });
}

export function buildCsv(block: SheetBlock): string {
  const field = (value: Cell) => {
    const text = String(value ?? '');
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [block.columns, ...block.rows].map((row) => row.map(field).join(',')).join('\r\n');
}

export function documentMarkdown(block: DocumentBlock): string {
  if (block.format === 'doc') return `# ${block.title}\n\n${block.markdown}`;
  if (block.format === 'sheet') {
    const row = (cells: Cell[]) => `| ${cells.map((cell) => String(cell).replace(/\|/g, '\\|')).join(' | ')} |`;
    return [`# ${block.title}`, '', row(block.columns), `| ${block.columns.map(() => '---').join(' | ')} |`, ...block.rows.map(row)].join('\n');
  }
  return [`# ${block.title}`, ...block.slides.flatMap((slide, index) => ['', `## ${index + 1}. ${slide.title}`, ...slide.bullets.map((bullet) => `- ${bullet}`), ...(slide.notes ? ['', `> ${slide.notes}`] : [])])].join('\n');
}

const htmlInline = (text: string) => runs(text).map((run) => {
  const safe = xml(run.text);
  return run.bold ? `<strong>${safe}</strong>` : run.italic ? `<em>${safe}</em>` : safe;
}).join('');

/** Print-ready HTML, so the browser can save a clean PDF. */
export function printHtml(block: DocumentBlock): string {
  let body = '';
  if (block.format === 'doc') {
    let list = '';
    const close = () => { if (list) { body += `</${list}>`; list = ''; } };
    for (const line of parseDocLines(block.markdown)) {
      if (line.kind === 'bullet' || line.kind === 'number') {
        const tag = line.kind === 'bullet' ? 'ul' : 'ol';
        if (list !== tag) { close(); body += `<${tag}>`; list = tag; }
        body += `<li>${htmlInline(line.text)}</li>`;
        continue;
      }
      close();
      if (line.kind === 'table') body += `<table>${line.rows.map((row, r) => `<tr>${row.map((cell) => r === 0 ? `<th>${htmlInline(cell)}</th>` : `<td>${htmlInline(cell)}</td>`).join('')}</tr>`).join('')}</table>`;
      else if (line.kind === 'h1') body += `<h2>${htmlInline(line.text)}</h2>`;
      else if (line.kind === 'h2') body += `<h3>${htmlInline(line.text)}</h3>`;
      else if (line.kind === 'h3') body += `<h4>${htmlInline(line.text)}</h4>`;
      else if (line.kind === 'quote') body += `<blockquote>${htmlInline(line.text)}</blockquote>`;
      else body += `<p>${htmlInline(line.text)}</p>`;
    }
    close();
    body = `<h1>${xml(block.title)}</h1>${body}`;
  } else if (block.format === 'sheet') {
    body = `<h1>${xml(block.title)}</h1><table><tr>${block.columns.map((c) => `<th>${xml(c)}</th>`).join('')}</tr>${block.rows.map((row) => `<tr>${row.map((cell) => `<td>${xml(String(cell))}</td>`).join('')}</tr>`).join('')}</table>`;
  } else {
    body = block.slides.map((slide, index) => `<section class="slide"><span class="n">${index + 1} / ${block.slides.length}</span><h2>${xml(slide.title)}</h2><ul>${slide.bullets.map((b) => `<li>${htmlInline(b)}</li>`).join('')}</ul></section>`).join('');
  }
  const deck = block.format === 'deck';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${xml(block.title)}</title><style>
@page { size: ${deck ? 'letter landscape' : 'letter'}; margin: ${deck ? '0' : '0.8in'}; }
body { font: 11pt/1.55 -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #1f2933; margin: 0; }
h1 { font-size: 22pt; margin: 0 0 18pt; color: #0f172a; } h2 { font-size: 15pt; color: #1c58c6; margin: 18pt 0 6pt; } h3 { font-size: 12.5pt; margin: 14pt 0 4pt; } h4 { font-size: 11pt; margin: 12pt 0 4pt; }
table { border-collapse: collapse; width: 100%; margin: 8pt 0 14pt; font-size: 10pt; } th, td { text-align: left; padding: 5pt 7pt; border-bottom: 1px solid #d5dce6; vertical-align: top; } th { font-weight: 650; }
blockquote { margin: 8pt 0; padding-left: 12pt; color: #475569; font-style: italic; }
.slide { box-sizing: border-box; height: 8.5in; width: 11in; padding: 0.9in 1in; page-break-after: always; position: relative; }
.slide h2 { font-size: 30pt; color: #0f172a; margin: 0 0 24pt; } .slide li { font-size: 17pt; margin-bottom: 10pt; } .slide .n { position: absolute; right: 1in; bottom: 0.6in; color: #64748b; font-size: 10pt; }
</style></head><body>${body}</body></html>`;
}

export function printDocument(block: DocumentBlock) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  document.body.append(frame);
  const doc = frame.contentDocument;
  if (!doc || !frame.contentWindow) { frame.remove(); return; }
  doc.open();
  doc.write(printHtml(block));
  doc.close();
  setTimeout(() => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 1500);
  }, 150);
}

export const documentLabel = (block: DocumentBlock) =>
  block.format === 'doc' ? 'Document' : block.format === 'sheet' ? `Spreadsheet · ${block.rows.length} rows` : `Presentation · ${block.slides.length} slides`;

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export type { DeckBlock };
