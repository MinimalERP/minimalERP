import type {
  DimensionalCharacteristic,
  QualityAnswer,
  QualityReport,
  QualityReportDraft,
  QualityReportsService,
} from '@minimalerp/ports';
import type { SupabaseLike } from './client';

type Row = Record<string, unknown>;
const array = <T>(value: unknown): readonly T[] => (Array.isArray(value) ? value as T[] : []);
const optional = (value: unknown): string | undefined => (value === null || value === undefined || value === '' ? undefined : String(value));

function reportFromRow(row: Row): QualityReport {
  const id = String(row['id']);
  const itemId = optional(row['item_id']);
  const issuedAt = optional(row['issued_at']);
  return {
    id,
    reportNo: String(row['report_no']),
    reportDate: String(row['report_date']).slice(0, 10),
    reportType: String(row['report_type']) as QualityReport['reportType'],
    status: String(row['status']) as QualityReport['status'],
    sourceVoucherId: String(row['source_voucher_id']),
    sourceKind: String(row['source_kind']) as QualityReport['sourceKind'],
    sourceNumber: String(row['source_number']),
    sourceLineNo: Number(row['source_line_no']),
    partyId: String(row['party_id'] ?? ''),
    ...(itemId ? { itemId } : {}),
    batchNo: String(row['batch_no']),
    customerName: String(row['customer_name'] ?? ''),
    customerAddress: String(row['customer_address'] ?? ''),
    partName: String(row['part_name'] ?? ''),
    partNo: String(row['part_no'] ?? ''),
    material: String(row['material'] ?? ''),
    quantity: String(row['quantity'] ?? ''),
    unit: String(row['unit'] ?? ''),
    heatNo: String(row['heat_no'] ?? ''),
    standard: String(row['standard'] ?? ''),
    process: String(row['process'] ?? ''),
    details: array(row['details']),
    remarks: String(row['remarks'] ?? ''),
    drawings: array(row['drawings']),
    createdAt: String(row['created_at']),
    ...(issuedAt ? { issuedAt } : {}),
  };
}

/** Browser gateway for quality forms and reports. Reads use RLS; writes are validated by the quality-reports Edge Function. */
export class SupabaseQualityReports implements QualityReportsService {
  constructor(private readonly client: SupabaseLike) {}

  async list(companyId: string): Promise<QualityAnswer<readonly QualityReport[]>> {
    try {
      const { data, error } = await this.client.from('quality_reports').select('*').eq('company_id', companyId).order('report_date', { ascending: false });
      if (error) return { ok: false, message: error.message };
      return { ok: true, value: (data ?? []).map(reportFromRow) };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'Could not load quality reports' };
    }
  }

  async saveDraft(companyId: string, report: QualityReportDraft): Promise<QualityAnswer<QualityReport>> {
    const result = await this.call({ action: 'report-save', companyId, report });
    return result.ok ? { ok: true, value: reportFromRow(result.value as Row) } : result;
  }

  async issue(companyId: string, reportId: string): Promise<QualityAnswer<QualityReport>> {
    const result = await this.call({ action: 'report-issue', companyId, reportId });
    return result.ok ? { ok: true, value: reportFromRow(result.value as Row) } : result;
  }

  async dimensionalForm(companyId: string, itemId: string): Promise<QualityAnswer<readonly DimensionalCharacteristic[]>> {
    try {
      const { data, error } = await this.client.from('item_dimensional_forms').select('characteristics').eq('company_id', companyId).eq('item_id', itemId);
      if (error) return { ok: false, message: error.message };
      return { ok: true, value: array<DimensionalCharacteristic>(data?.[0]?.['characteristics']) };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'Could not load the item dimensions' };
    }
  }

  async saveDimensionalForm(companyId: string, itemId: string, rows: readonly DimensionalCharacteristic[]): Promise<QualityAnswer<void>> {
    const result = await this.call({ action: 'dimensions-save', companyId, itemId, characteristics: rows });
    return result.ok ? { ok: true, value: undefined } : result;
  }

  private async call(body: Record<string, unknown>): Promise<QualityAnswer<Row>> {
    try {
      const { data, error } = await this.client.functions.invoke('quality-reports', { body });
      if (error) {
        const context = error.context as { json?: () => Promise<unknown> } | undefined;
        if (context?.json) {
          try {
            const response = await context.json() as { message?: string };
            if (response.message) return { ok: false, message: response.message };
          } catch {
            // The edge may have returned a non-JSON gateway error; show its normal message below.
          }
        }
        return { ok: false, message: error.message };
      }
      const response = data as { ok?: boolean; value?: Row; message?: string } | null;
      return response?.ok === true && response.value
        ? { ok: true, value: response.value }
        : { ok: false, message: response?.message ?? 'The server refused the quality report change' };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'Could not reach the quality reports service' };
    }
  }
}
