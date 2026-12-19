import { UnprocessableEntityException } from '@nestjs/common';
import { allocateFifoConsumption, classifyAgingBucket } from './fifo.utils';

describe('FIFO Inventory Costing & Aging Utils', () => {
  it('consumes oldest cost layers first across multiple lots', () => {
    // Lot 1: 10 pcs @ ETB 50.00, Lot 2: 20 pcs @ ETB 65.00
    // Sell 15 pcs -> 10 * 50 + 5 * 65 = 500 + 325 = ETB 825.0000
    const res = allocateFifoConsumption(
      [
        { id: 'lot-1', remainingQty: '10', unitCost: '50.000000' },
        { id: 'lot-2', remainingQty: '20', unitCost: '65.000000' },
      ],
      '15',
      'Cooking Oil 5L',
    );

    expect(res.allocations).toHaveLength(2);
    expect(res.allocations[0]).toMatchObject({
      layerId: 'lot-1',
      consumedQty: '10.000000',
      newRemainingQty: '0.000000',
      lineCost: '500.0000',
    });
    expect(res.allocations[1]).toMatchObject({
      layerId: 'lot-2',
      consumedQty: '5.000000',
      newRemainingQty: '15.000000',
      lineCost: '325.0000',
    });
    expect(res.totalCogs).toBe('825.0000');
    expect(res.weightedUnitCost).toBe('55.000000');
  });

  it('handles fractional kg quantities with exact 6dp/4dp precision', () => {
    const res = allocateFifoConsumption(
      [{ id: 'lot-teff', remainingQty: '5.500000', unitCost: '112.333333' }],
      '2.250000',
      'White Teff (kg)',
    );
    expect(res.totalCogs).toBe('252.7500');
    expect(res.allocations[0].newRemainingQty).toBe('3.250000');
  });

  it('blocks negative stock when requested quantity exceeds available FIFO layers', () => {
    expect(() =>
      allocateFifoConsumption(
        [{ id: 'lot-1', remainingQty: '4', unitCost: '100' }],
        '5',
        'Sugar 1kg',
      ),
    ).toThrow(UnprocessableEntityException);
  });

  it('classifies AR/AP aging buckets deterministically', () => {
    const ref = new Date('2026-12-19T00:00:00Z');
    expect(classifyAgingBucket(new Date('2026-12-10T00:00:00Z'), ref)).toBe('0-30');
    expect(classifyAgingBucket(new Date('2026-11-10T00:00:00Z'), ref)).toBe('31-60');
    expect(classifyAgingBucket(new Date('2026-10-05T00:00:00Z'), ref)).toBe('61-90');
    expect(classifyAgingBucket(new Date('2026-08-01T00:00:00Z'), ref)).toBe('90+');
  });
});
