import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import * as fs from 'fs';
import * as path from 'path';
import PDFDocument from 'pdfkit';

const ETHIOPIC_REGEX = /[\u1200-\u137F]/;

function findEthiopicFontPath(): string | null {
  const candidates = [
    process.env.EVERWISE_PDF_FONT_PATH,
    path.resolve(process.cwd(), 'assets/fonts/NotoSansEthiopic-Regular.ttf'),
    '/usr/share/fonts/truetype/noto/NotoSansEthiopic-Regular.ttf',
    '/usr/share/fonts/noto/NotoSansEthiopic-Regular.ttf',
    'C:\\Windows\\Fonts\\ebrima.ttf',
    'C:\\Windows\\Fonts\\nyala.ttf',
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function payloadContainsEthiopic(payload: ExportTablePayload): boolean {
  if (ETHIOPIC_REGEX.test(payload.title) || ETHIOPIC_REGEX.test(payload.businessName) || ETHIOPIC_REGEX.test(payload.subtitle)) {
    return true;
  }
  if (payload.headers.some((h) => ETHIOPIC_REGEX.test(h))) return true;
  if (payload.totalsRow?.some((c) => ETHIOPIC_REGEX.test(String(c ?? '')))) return true;
  return payload.rows.some((row) => row.some((c) => ETHIOPIC_REGEX.test(String(c ?? ''))));
}

export interface ExportTablePayload {
  title: string;
  businessName: string;
  currency: string;
  subtitle: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  totalsRow?: Array<string | number>;
}

/**
 * Neutralize CSV formula injection vectors (=, +, -, @, tab, CR) on untrusted text cells.
 */
function escapeCsvCell(value: string | number): string {
  const raw = String(value ?? '');
  const trimmed = raw.replace(/\r?\n/g, ' ');
  const isNumericString = /^-?\d+(\.\d+)?$/.test(trimmed);
  const safe =
    !isNumericString && /^[=+\-@\t]/.test(trimmed) ? `'${trimmed}` : trimmed;
  if (/[",]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

@Injectable()
export class ReportExportService {
  buildCsvBuffer(payload: ExportTablePayload): Buffer {
    const lines: string[] = [
      escapeCsvCell(`${payload.businessName} — ${payload.title}`),
      escapeCsvCell(payload.subtitle),
      '',
      payload.headers.map(escapeCsvCell).join(','),
      ...payload.rows.map((row) => row.map(escapeCsvCell).join(',')),
    ];
    if (payload.totalsRow) {
      lines.push(payload.totalsRow.map(escapeCsvCell).join(','));
    }
    return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8');
  }

  async buildXlsxBuffer(payload: ExportTablePayload): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Everwise AI';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet(payload.title.slice(0, 31));
    sheet.addRow([`${payload.businessName} — ${payload.title}`]).font = {
      bold: true,
      size: 14,
      color: { argb: 'FF0F1F3D' },
    };
    sheet.addRow([payload.subtitle]).font = { italic: true, size: 10, color: { argb: 'FF64748B' } };
    sheet.addRow([]);

    const headerRow = sheet.addRow(payload.headers);
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0F1F3D' },
      };
    });

    for (const row of payload.rows) {
      sheet.addRow(row);
    }

    if (payload.totalsRow) {
      const totalRow = sheet.addRow(payload.totalsRow);
      totalRow.font = { bold: true };
      totalRow.eachCell((cell) => {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF1F5F9' },
        };
      });
    }

    sheet.columns.forEach((col) => {
      col.width = 22;
    });

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  buildPdfBuffer(payload: ExportTablePayload): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 40 });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // Register Ethiopic Unicode font when Amharic/Ge'ez characters are present
      const needsEthiopic = payloadContainsEthiopic(payload);
      const ethiopicFontPath = needsEthiopic ? findEthiopicFontPath() : null;
      const bodyFont = ethiopicFontPath ? 'EthiopicUnicode' : 'Helvetica';
      const boldFont = ethiopicFontPath ? 'EthiopicUnicode' : 'Helvetica-Bold';
      if (ethiopicFontPath) {
        doc.registerFont('EthiopicUnicode', ethiopicFontPath);
      }

      // Header bar matching Everwise Deep Navy brand identity
      doc.rect(0, 0, doc.page.width, 72).fill('#0F1F3D');
      doc
        .font(boldFont)
        .fillColor('#2EC4B6')
        .fontSize(10)
        .text('EVERWISE FINANCIAL REPORT', 40, 18);
      doc
        .font(boldFont)
        .fillColor('#FFFFFF')
        .fontSize(16)
        .text(`${payload.businessName} — ${payload.title}`, 40, 34, { width: 515 });

      doc.moveDown(2);
      doc.font(bodyFont).fillColor('#475569').fontSize(9).text(payload.subtitle, 40, 86);

      const startY = 112;
      const colCount = payload.headers.length;
      const tableWidth = doc.page.width - 80;
      const colWidth = tableWidth / colCount;

      let y = startY;
      doc.rect(40, y, tableWidth, 22).fill('#F1F5F9');
      doc.fillColor('#0F1F3D').fontSize(9).font(boldFont);
      payload.headers.forEach((header, idx) => {
        doc.text(header, 46 + idx * colWidth, y + 6, { width: colWidth - 10 });
      });

      y += 24;
      doc.font(bodyFont).fontSize(9).fillColor('#1E293B');

      const allRows = payload.totalsRow
        ? [...payload.rows, payload.totalsRow]
        : payload.rows;

      for (let i = 0; i < allRows.length; i++) {
        const isTotals = Boolean(payload.totalsRow && i === allRows.length - 1);
        if (y > doc.page.height - 60) {
          doc.addPage();
          y = 50;
        }
        if (isTotals) {
          doc.rect(40, y - 2, tableWidth, 20).fill('#E2E8F0');
          doc.font(boldFont).fillColor('#0F1F3D');
        }
        const row = allRows[i];
        row.forEach((cell, idx) => {
          doc.text(String(cell ?? ''), 46 + idx * colWidth, y + 2, {
            width: colWidth - 10,
            align: idx === row.length - 1 ? 'right' : 'left',
          });
        });
        if (isTotals) {
          doc.font(bodyFont).fillColor('#1E293B');
        }
        y += 18;
      }

      doc
        .fillColor('#94A3B8')
        .fontSize(7.5)
        .text(
          `Generated by Everwise (${payload.currency}) • Operational financial report — review with a qualified accountant for statutory tax filings.`,
          40,
          doc.page.height - 32,
          { align: 'center', width: tableWidth },
        );

      doc.end();
    });
  }
}
