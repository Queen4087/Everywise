import { ReportExportService } from './report-export.service';

describe('ReportExportService (CSV / XLSX / PDF)', () => {
  const service = new ReportExportService();
  const sample = {
    title: 'Income Statement',
    businessName: 'Dire Dawa General Store',
    currency: 'ETB',
    subtitle: 'Period: 2026-07-01 to 2026-12-31',
    headers: ['Code', 'Account', 'Section', 'Amount (ETB)'],
    rows: [
      ['4010', 'Sales Revenue', 'Revenue', '450000.0000'],
      ['5010', 'Cost of Goods Sold', 'COGS', '280000.0000'],
      ['6010', '=SUM(1,2) Malicious Note', 'Operating Expense', '65000.0000'],
    ],
    totalsRow: ['', 'Net Profit', '', '105000.0000'],
  };

  it('generates RFC-4180 CSV with BOM and neutralizes formula injection', () => {
    const csv = service.buildCsvBuffer(sample).toString('utf8');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Dire Dawa General Store');
    expect(csv).toContain("'=SUM(1,2) Malicious Note");
    expect(csv).toContain('105000.0000');
  });

  it('generates valid XLSX workbook binary', async () => {
    const xlsx = await service.buildXlsxBuffer(sample);
    expect(xlsx.length).toBeGreaterThan(1000);
    // XLSX is a ZIP archive starting with PK\x03\x04
    expect(xlsx.subarray(0, 2).toString('ascii')).toBe('PK');
  });

  it('generates valid PDF binary', async () => {
    const pdf = await service.buildPdfBuffer(sample);
    expect(pdf.length).toBeGreaterThan(500);
    expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('generates valid PDF binary containing Amharic (Ge\'ez) text', async () => {
    const pdf = await service.buildPdfBuffer({
      ...sample,
      businessName: 'ድሬዳዋ አጠቃላይ መደብር',
      title: 'የገቢ መግለጫ',
      rows: [['4010', 'የሽያጭ ገቢ', 'ገቢ', '450000.0000']],
    });
    expect(pdf.length).toBeGreaterThan(1000);
    expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });
});
