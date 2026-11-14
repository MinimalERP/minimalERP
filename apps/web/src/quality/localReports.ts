import type { DimensionalCharacteristic, QualityAnswer, QualityReport, QualityReportDraft, QualityReportsService } from '@minimalerp/ports';

interface LocalQualityData {
  readonly reports: readonly QualityReport[];
  readonly forms: Readonly<Record<string, readonly DimensionalCharacteristic[]>>;
  readonly counters: Readonly<Record<string, number>>;
}

const memory = new Map<string, LocalQualityData>();
const empty: LocalQualityData = { reports: [], forms: {}, counters: {} };

/** Quality documents for browser-only books, persisted separately from the accounting change log. */
export class LocalQualityReports implements QualityReportsService {
  private key(companyId: string): string { return `minimalerp-quality-${companyId}`; }

  private read(companyId: string): LocalQualityData {
    const key = this.key(companyId);
    try {
      const saved = window.localStorage.getItem(key);
      if (saved) return JSON.parse(saved) as LocalQualityData;
    } catch {
      // Private browsing or blocked storage falls back to this page's memory.
    }
    return memory.get(key) ?? empty;
  }

  private write(companyId: string, data: LocalQualityData): void {
    const key = this.key(companyId);
    memory.set(key, structuredClone(data));
    try { window.localStorage.setItem(key, JSON.stringify(data)); } catch { /* memory remains usable for this page */ }
  }

  async list(companyId: string): Promise<QualityAnswer<readonly QualityReport[]>> {
    return { ok: true, value: this.read(companyId).reports };
  }

  async saveDraft(companyId: string, draft: QualityReportDraft): Promise<QualityAnswer<QualityReport>> {
    const data = this.read(companyId);
    const previous = data.reports.find((report) => report.id === draft.id);
    if (previous?.status === 'issued') return { ok: false, message: 'An issued report is read-only. Create a new report for a correction.' };
    const duplicateBatch = data.reports.find((report) => report.id !== draft.id && report.sourceVoucherId === draft.sourceVoucherId && report.sourceLineNo === draft.sourceLineNo && report.batchNo.trim().toLocaleLowerCase() === draft.batchNo.trim().toLocaleLowerCase());
    if (duplicateBatch) return { ok: false, message: `Batch ${draft.batchNo} already has report ${duplicateBatch.reportNo} for this source line.` };
    const month = Number(draft.reportDate.slice(5, 7));
    const yearStart = Number(draft.reportDate.slice(0, 4)) - (month < 4 ? 1 : 0);
    const year = String(yearStart).slice(-2) + '-' + String(yearStart + 1).slice(-2);
    const counterKey = `MC/TR/${year}`;
    const next = previous?.reportNo ? data.counters[counterKey] ?? 1 : data.counters[counterKey] ?? 1;
    const report: QualityReport = {
      ...draft,
      reportNo: previous?.reportNo ?? `MC/TR/${year}/${String(next).padStart(3, '0')}`,
      status: 'draft',
      createdAt: previous?.createdAt ?? new Date().toISOString(),
    };
    const updated = [report, ...data.reports.filter((candidate) => candidate.id !== draft.id)];
    this.write(companyId, { ...data, reports: updated, counters: previous ? data.counters : { ...data.counters, [counterKey]: next + 1 } });
    return { ok: true, value: report };
  }

  async issue(companyId: string, reportId: string): Promise<QualityAnswer<QualityReport>> {
    const data = this.read(companyId);
    const report = data.reports.find((candidate) => candidate.id === reportId);
    if (!report) return { ok: false, message: 'That report could not be found' };
    const issued = { ...report, status: 'issued' as const, issuedAt: new Date().toISOString() };
    this.write(companyId, { ...data, reports: data.reports.map((candidate) => candidate.id === reportId ? issued : candidate) });
    return { ok: true, value: issued };
  }

  async dimensionalForm(companyId: string, itemId: string): Promise<QualityAnswer<readonly DimensionalCharacteristic[]>> {
    return { ok: true, value: this.read(companyId).forms[itemId] ?? [] };
  }

  async saveDimensionalForm(companyId: string, itemId: string, rows: readonly DimensionalCharacteristic[]): Promise<QualityAnswer<void>> {
    const data = this.read(companyId);
    this.write(companyId, { ...data, forms: { ...data.forms, [itemId]: structuredClone(rows) } });
    return { ok: true, value: undefined };
  }
}
