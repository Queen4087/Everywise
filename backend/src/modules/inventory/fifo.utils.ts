import { UnprocessableEntityException } from '@nestjs/common';
import Decimal from 'decimal.js';
import { toDecimal } from '../../common/utils/decimal.utils';

export interface FifoLayerInput {
  id: string;
  remainingQty: Decimal.Value;
  unitCost: Decimal.Value;
  receivedAt?: Date;
}

export interface FifoLayerAllocation {
  layerId: string;
  consumedQty: string;
  newRemainingQty: string;
  unitCost: string;
  lineCost: string;
}

export interface FifoConsumptionResult {
  allocations: FifoLayerAllocation[];
  totalConsumedQty: string;
  totalCogs: string;
  weightedUnitCost: string;
}

/**
 * Pure deterministic FIFO layer consumption allocator (zero floating-point math).
 * Expects `layers` ordered oldest-first (`receivedAt ASC, createdAt ASC`).
 * Rejects insufficient stock to prevent negative inventory and preserve FIFO lot integrity.
 */
export function allocateFifoConsumption(
  layers: FifoLayerInput[],
  requiredQtyInput: Decimal.Value,
  productLabel = 'product',
): FifoConsumptionResult {
  const requiredQty = toDecimal(requiredQtyInput).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
  if (requiredQty.lessThanOrEqualTo(0)) {
    throw new UnprocessableEntityException({
      errorCode: 'FIFO_INVALID_QUANTITY',
      message: `Quantity to consume for ${productLabel} must be greater than zero.`,
    });
  }

  let remainingToFulfill = requiredQty;
  let totalCost = new Decimal(0);
  const allocations: FifoLayerAllocation[] = [];

  for (const layer of layers) {
    if (remainingToFulfill.isZero()) break;
    const available = toDecimal(layer.remainingQty).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
    if (available.lessThanOrEqualTo(0)) continue;

    const unitCost = toDecimal(layer.unitCost).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
    const take = Decimal.min(available, remainingToFulfill);
    const lineCost = take.times(unitCost).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
    const newRemaining = available.minus(take).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);

    allocations.push({
      layerId: layer.id,
      consumedQty: take.toFixed(6),
      newRemainingQty: newRemaining.toFixed(6),
      unitCost: unitCost.toFixed(6),
      lineCost: lineCost.toFixed(4),
    });

    totalCost = totalCost.plus(lineCost);
    remainingToFulfill = remainingToFulfill.minus(take);
  }

  if (remainingToFulfill.greaterThan(0)) {
    const availableTotal = requiredQty.minus(remainingToFulfill).toFixed(6);
    throw new UnprocessableEntityException({
      errorCode: 'INSUFFICIENT_STOCK',
      message: `Insufficient FIFO stock for ${productLabel}: requested ${requiredQty.toFixed(6)}, available ${availableTotal}. Negative stock is blocked.`,
    });
  }

  const finalTotalCogs = totalCost.toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  const weightedUnitCost = finalTotalCogs
    .div(requiredQty)
    .toDecimalPlaces(6, Decimal.ROUND_HALF_UP);

  return {
    allocations,
    totalConsumedQty: requiredQty.toFixed(6),
    totalCogs: finalTotalCogs.toFixed(4),
    weightedUnitCost: weightedUnitCost.toFixed(6),
  };
}

/**
 * Deterministic AR/AP aging bucket calculator.
 */
export type AgingBucketKey = '0-30' | '31-60' | '61-90' | '90+';

export function classifyAgingBucket(dueDate: Date, asOfDate: Date = new Date()): AgingBucketKey {
  const dueUtc = Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate());
  const refUtc = Date.UTC(asOfDate.getUTCFullYear(), asOfDate.getUTCMonth(), asOfDate.getUTCDate());
  const daysPastDue = Math.floor((refUtc - dueUtc) / 86_400_000);
  if (daysPastDue <= 30) return '0-30';
  if (daysPastDue <= 60) return '31-60';
  if (daysPastDue <= 90) return '61-90';
  return '90+';
}
