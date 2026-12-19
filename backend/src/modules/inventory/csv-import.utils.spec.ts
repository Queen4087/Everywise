import { parseProductsCsv } from './csv-import.utils';

describe('parseProductsCsv', () => {
  it('validates rows, normalizes SKUs, formats decimals, and flags duplicates', () => {
    const csv = [
      'name,sku,sellingPrice,defaultPurchaseCost,unit,minStockLevel',
      '"White Teff 50kg",teff-50,4950.5,4200,bag,5',
      'Cooking Oil 5L,oil-5l,1250,1080.25,bottle,10',
      'Existing Item,EX-01,100,80,pcs,2',
      'Duplicate In File,teff-50,5000,4200,bag,5',
      'Bad Price Item,BAD-01,abc,10,pcs,1',
    ].join('\n');

    const result = parseProductsCsv(csv, new Set(['EX-01']));
    expect(result.validRows).toHaveLength(2);
    expect(result.validRows[0]).toMatchObject({
      name: 'White Teff 50kg',
      sku: 'TEFF-50',
      sellingPrice: '4950.5000',
      defaultPurchaseCost: '4200.000000',
      unit: 'bag',
      minStockLevel: '5.000000',
    });
    expect(result.errors).toHaveLength(3);
    expect(result.errors.map((e) => e.rowNumber)).toEqual([4, 5, 6]);
  });

  it('rejects CSV missing required headers', () => {
    const result = parseProductsCsv('title,price\nItem,10', new Set());
    expect(result.validRows).toHaveLength(0);
    expect(result.errors[0].message).toContain('Required header columns missing');
  });
});
