import type { Masters } from '@minimalerp/domain';
import type { QualityInspectionRow, QualityReportType } from '@minimalerp/ports';
import type { Voucher } from '@minimalerp/domain';

export const QUALITY_PRESETS: readonly {
  readonly value: QualityReportType;
  readonly label: string;
  readonly title: string;
  readonly process: string;
  readonly details: readonly QualityInspectionRow[];
}[] = [
  {
    value: 'pickling-passivation', label: 'Acid Pickling & Passivation', title: 'PICKLING & PASSIVATION TEST REPORT', process: 'Pickling & Passivation',
    details: [
      { parameter: 'Process', observation: 'Pickling and passivation' },
      { parameter: 'Colour', observation: 'Off-white colour' },
      { parameter: 'Visual Inspection', observation: 'Free from rust; slight black forging and pitting marks visible.' },
      { parameter: 'CuSO4 Test', observation: 'OK. Surface is free from red copper (Cu) deposit.' },
    ],
  },
  {
    value: 'electroplating', label: 'Electroplating', title: 'ELECTROPLATING TEST REPORT', process: 'Electroplating',
    details: [
      { parameter: 'Process', observation: '' },
      { parameter: 'Coating / Deposit', observation: '' },
      { parameter: 'Appearance', observation: '' },
      { parameter: 'Coating Thickness', observation: '' },
    ],
  },
  {
    value: 'dimensional-inspection', label: 'Dimensional Inspection Report', title: 'DIMENSIONAL INSPECTION REPORT', process: 'Dimensional Inspection', details: [],
  },
  {
    value: 'test-certificate', label: 'Test Certificate', title: 'TEST CERTIFICATE', process: 'Testing / Inspection',
    details: [
      { parameter: 'Material', observation: '' },
      { parameter: 'Chemical Composition', observation: '' },
      { parameter: 'Mechanical Properties', observation: '' },
      { parameter: 'Inspection Result', observation: '' },
    ],
  },
];

export const presetOf = (type: QualityReportType) => QUALITY_PRESETS.find((preset) => preset.value === type) ?? QUALITY_PRESETS[0]!;

export interface QualitySourceLine {
  readonly lineNo: number;
  readonly itemId?: string;
  readonly itemLabel: string;
  readonly partNo: string;
  readonly material: string;
  readonly quantity: string;
  readonly unit: string;
}

type UnknownRecord = Record<string, unknown>;
const record = (value: unknown): UnknownRecord => (typeof value === 'object' && value !== null ? value as UnknownRecord : {});
const str = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');

/** Lines eligible for a one-batch report, preserving the one-based line number as a reference into the posted source voucher. */
export function qualitySourceLines(voucher: Voucher, masters: Masters): readonly QualitySourceLine[] {
  const content = record(voucher.content);
  const kind = masters.voucherType(voucher.voucherTypeId)?.baseKind;
  const entries = kind === 'stockJournal' ? (Array.isArray(content['entries']) ? content['entries'] : []) : (Array.isArray(content['lines']) ? content['lines'] : []);
  return entries.flatMap((value, index) => {
    const line = record(value);
    if (kind === 'stockJournal' && line['direction'] !== 'in') return [];
    const itemId = str(line['itemId']) || undefined;
    const item = itemId ? masters.stockItem(itemId as never) : undefined;
    return [{
      lineNo: index + 1,
      ...(itemId ? { itemId } : {}),
      itemLabel: item?.name ?? str(line['description']) ?? `Line ${index + 1}`,
      partNo: item?.code ?? item?.alias ?? '',
      material: '',
      quantity: str(line['qty']),
      unit: str(line['unit']) || (item ? masters.unit(item.unitId)?.symbol ?? '' : ''),
    }];
  });
}

export function partySnapshot(voucher: Voucher, masters: Masters): { partyId: string; customerName: string; customerAddress: string } {
  const content = record(voucher.content);
  const partyId = str(content['partyId']);
  const party = partyId ? masters.party(partyId as never) : undefined;
  const details = record(content['partyDetails']);
  const address = record(details['billTo']);
  const customerName = str(details['mailingName']) || party?.name || '';
  const lines = [str(address['lines']), [str(address['stateCode']), str(address['pincode'])].filter(Boolean).join(' '), str(address['country'])].filter(Boolean);
  return { partyId, customerName, customerAddress: lines.join('\n') || party?.address || '' };
}

export function specificationOf(row: { readonly nominal: string; readonly tolerancePlus: string; readonly toleranceMinus: string; readonly unit: string }): string {
  const value = row.nominal ? row.nominal : '';
  const tol = row.tolerancePlus || row.toleranceMinus
    ? ` +${row.tolerancePlus || '0'} / -${row.toleranceMinus || '0'}`
    : '';
  return `${value}${tol}${row.unit ? ` ${row.unit}` : ''}`.trim();
}
