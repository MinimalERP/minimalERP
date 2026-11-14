import type { Frame } from '@minimalerp/command';
import type { Masters, Voucher } from '@minimalerp/domain';
import type { QualityInspectionRow, QualityReport, QualityReportDraft, QualityReportType } from '@minimalerp/ports';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { presetOf, QUALITY_PRESETS, partySnapshot, qualitySourceLines, specificationOf } from '../quality/reports';
import { useFrameState, useServices, useSubscriptions } from '../shell/hooks';
import type { ScreenRef } from '../shell/router';
import type { QualityReportDoc } from '../ui/PrintView';
import { formatDate } from '../vouchers/format';

type Mode = 'list' | 'create' | 'display' | 'alter';
type SourceMode = 'customer' | 'stockJournal';
const isSource = (v: Voucher, masters: Masters) => {
  const kind = masters.voucherType(v.voucherTypeId)?.baseKind;
  return v.status === 'posted' && (kind === 'sales' || kind === 'deliveryChallan' || kind === 'stockJournal');
};
const sourceKindLabel = (kind: QualityReportDraft['sourceKind']) => kind === 'sales' ? 'Invoice' : kind === 'deliveryChallan' ? 'Delivery Challan' : 'Stock Journal';
const dateToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const emptyDraft = (): QualityReportDraft => ({
  id: crypto.randomUUID(), reportDate: dateToday(), reportType: 'pickling-passivation', sourceVoucherId: '', sourceKind: 'sales', sourceNumber: '',
  sourceLineNo: 0, partyId: '', batchNo: '', customerName: '', customerAddress: '', partName: '', partNo: '', material: '',
  quantity: '', unit: '', heatNo: '', standard: '', process: presetOf('pickling-passivation').process,
  details: structuredClone(presetOf('pickling-passivation').details), remarks: '', drawings: [],
});
const asDraft = (report: QualityReport): QualityReportDraft => ({
  id: report.id, reportDate: report.reportDate, reportType: report.reportType, sourceVoucherId: report.sourceVoucherId,
  sourceKind: report.sourceKind, sourceNumber: report.sourceNumber, sourceLineNo: report.sourceLineNo, partyId: report.partyId,
  ...(report.itemId ? { itemId: report.itemId } : {}), batchNo: report.batchNo, customerName: report.customerName,
  customerAddress: report.customerAddress, partName: report.partName, partNo: report.partNo, material: report.material,
  quantity: report.quantity, unit: report.unit, heatNo: report.heatNo, standard: report.standard, process: report.process,
  details: report.details, remarks: report.remarks, drawings: report.drawings,
});
const reportDoc = (report: QualityReport): QualityReportDoc => ({
  kind: 'quality', title: presetOf(report.reportType).title, reportNo: report.reportNo, date: report.reportDate, state: report.status,
  referenceDoc: `${sourceKindLabel(report.sourceKind)} ${report.sourceNumber}`,
  customer: report.customerName, address: report.customerAddress, process: report.process, partName: report.partName,
  material: report.material, partNo: report.partNo, quantity: report.quantity, unit: report.unit,
  batchNo: report.batchNo, heatNo: report.heatNo, standard: report.standard, details: report.details,
  remarks: report.remarks, drawings: report.drawings.map((drawing) => ({ name: drawing.name, updatedAt: drawing.updatedAt })),
});

export function QualityReportsScreen({ frame, mode, id }: { readonly frame: Frame<ScreenRef>; readonly mode: Mode; readonly id?: string }) {
  const { books: host, qualityReports: service, cadFiles, app, print } = useServices();
  useSubscriptions(host);
  const books = host.current;
  const [reports, setReports] = useState<readonly QualityReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [problem, setProblem] = useState<string | undefined>();
  const [notice, setNotice] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [drawings, setDrawings] = useState<readonly { id: string; name: string; updatedAt: string }[]>([]);
  const [sourceMode, setSourceMode] = useState<SourceMode>('customer');
  const loadedReport = useRef('');
  const loadedDimensions = useRef('');
  const [draft, setDraft] = useFrameState<QualityReportDraft>(frame, 'quality-report-draft', emptyDraft());

  const companyId = books?.companyId as string | undefined;
  useEffect(() => {
    if (!service || !companyId) { setReports([]); setLoading(false); return; }
    let live = true;
    setLoading(true);
    void service.list(companyId).then((result) => {
      if (!live) return;
      if (result.ok) { setReports(result.value); setProblem(undefined); }
      else setProblem(result.message);
      setLoading(false);
    });
    return () => { live = false; };
  }, [service, companyId]);

  const currentReport = mode === 'create' ? undefined : reports.find((report) => report.id === id);
  useEffect(() => {
    if (!currentReport || loadedReport.current === currentReport.id) return;
    loadedReport.current = currentReport.id;
    setDraft(asDraft(currentReport));
    setSourceMode(currentReport.sourceKind === 'stockJournal' ? 'stockJournal' : 'customer');
    loadedDimensions.current = currentReport.itemId ? `${currentReport.reportType}:${currentReport.itemId}` : '';
  }, [currentReport?.id]);

  const customers = useMemo(() => books ? (books.masters.data.parties ?? [])
    .filter((party) => party.isActive && (party.roles ?? []).includes('customer'))
    .slice().sort((a, b) => a.name.localeCompare(b.name)) : [], [books?.masters]);
  const sourceVouchers = useMemo(() => books ? books.vouchers
    .filter((voucher) => isSource(voucher, books.masters))
    .slice().sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number)) : [], [books?.vouchers, books?.masters]);
  const customerSourceVouchers = useMemo(() => books && draft.partyId ? sourceVouchers
    .filter((voucher) => books.masters.voucherType(voucher.voucherTypeId)?.baseKind !== 'stockJournal' && partySnapshot(voucher, books.masters).partyId === draft.partyId) : [], [sourceVouchers, draft.partyId, books?.masters]);
  const stockJournalVouchers = useMemo(() => books ? sourceVouchers
    .filter((voucher) => books.masters.voucherType(voucher.voucherTypeId)?.baseKind === 'stockJournal' && qualitySourceLines(voucher, books.masters).length > 0) : [], [sourceVouchers, books?.masters]);
  const availableSourceVouchers = sourceMode === 'stockJournal' ? stockJournalVouchers : customerSourceVouchers;
  const selectedSource = availableSourceVouchers.find((voucher) => voucher.id === draft.sourceVoucherId);
  const sourceLines = selectedSource && books ? qualitySourceLines(selectedSource, books.masters) : [];
  const selectedLine = sourceLines.find((line) => line.lineNo === draft.sourceLineNo);
  const readOnly = mode === 'display' || currentReport?.status === 'issued';

  useEffect(() => {
    if (!companyId || !draft.itemId || !cadFiles) { setDrawings([]); return; }
    let live = true;
    void cadFiles.list(companyId, draft.itemId).then((result) => {
      if (live) setDrawings(result.ok ? result.value : []);
    });
    return () => { live = false; };
  }, [companyId, draft.itemId, cadFiles]);

  useEffect(() => {
    if (draft.reportType !== 'dimensional-inspection' || !draft.itemId || !service || !companyId) return;
    const key = `${draft.reportType}:${draft.itemId}`;
    if (loadedDimensions.current === key) return;
    loadedDimensions.current = key;
    void service.dimensionalForm(companyId, draft.itemId).then((result) => {
      if (!result.ok) return setProblem(result.message);
      if (result.value.length === 0) return setNotice('This item has no dimensional form yet. Add its inspection dimensions in Item Master.');
      if (draft.reportType === 'dimensional-inspection' && draft.itemId) {
        setDraft({ ...draft, details: result.value.map((row) => ({ parameter: row.name, specification: specificationOf(row), observation: '', result: '' })) });
      }
    });
  }, [draft.reportType, draft.itemId, service, companyId]);

  const patch = <K extends keyof QualityReportDraft>(key: K, value: QualityReportDraft[K]) => {
    setDraft({ ...draft, [key]: value });
    setProblem(undefined);
    setNotice(undefined);
  };
  const chooseSourceMode = (value: SourceMode) => {
    if (sourceMode === value) return;
    setSourceMode(value);
    const { itemId: _oldItem, ...withoutItem } = draft;
    setDraft({
      ...withoutItem,
      sourceVoucherId: '', sourceKind: value === 'stockJournal' ? 'stockJournal' : 'sales', sourceNumber: '', sourceLineNo: 0,
      partyId: '', customerName: '', customerAddress: '', partName: '', partNo: '', material: '', batchNo: '',
      quantity: '', unit: '', heatNo: '', details: structuredClone(presetOf(draft.reportType).details), drawings: [],
    });
    loadedDimensions.current = '';
    setProblem(undefined);
    setNotice(undefined);
  };
  const chooseCustomer = (partyId: string) => {
    if (!books) return;
    const customer = customers.find((party) => party.id === partyId);
    const { itemId: _oldItem, ...withoutItem } = draft;
    setDraft({
      ...withoutItem,
      sourceVoucherId: '', sourceKind: 'sales', sourceNumber: '', sourceLineNo: 0,
      partyId, customerName: customer?.name ?? '', customerAddress: customer?.address ?? '',
      partName: '', partNo: '', material: '', batchNo: '', quantity: '', unit: '', heatNo: '',
      details: structuredClone(presetOf(draft.reportType).details), drawings: [],
    });
    loadedDimensions.current = '';
    setProblem(undefined);
    setNotice(undefined);
  };
  const chooseSource = (sourceId: string) => {
    const source = availableSourceVouchers.find((voucher) => voucher.id === sourceId);
    const contentLines = source && books ? qualitySourceLines(source, books.masters) : [];
    const line = contentLines[0];
    const { itemId: _oldItem, ...withoutItem } = draft;
    if (!source || !line || !books) {
      const customer = sourceMode === 'customer' ? customers.find((party) => party.id === draft.partyId) : undefined;
      setDraft({ ...withoutItem, sourceVoucherId: '', sourceKind: sourceMode === 'stockJournal' ? 'stockJournal' : 'sales', sourceNumber: '', sourceLineNo: 0, partyId: sourceMode === 'stockJournal' ? '' : draft.partyId, customerName: customer?.name ?? '', customerAddress: customer?.address ?? '', partName: '', partNo: '', material: '', quantity: '', unit: '', drawings: [] });
      loadedDimensions.current = '';
      return;
    }
    const baseKind = books.masters.voucherType(source.voucherTypeId)?.baseKind;
    const sourceKind: QualityReportDraft['sourceKind'] = baseKind === 'deliveryChallan' ? 'deliveryChallan' : baseKind === 'stockJournal' ? 'stockJournal' : 'sales';
    const customer = sourceKind === 'stockJournal' ? { partyId: '', customerName: '', customerAddress: '' } : partySnapshot(source, books.masters);
    setDraft({
      ...withoutItem, sourceVoucherId: source.id, sourceKind, sourceNumber: source.number,
      sourceLineNo: line.lineNo, partyId: customer.partyId, customerName: customer.customerName, customerAddress: customer.customerAddress,
      ...(line.itemId ? { itemId: line.itemId } : {}), partName: line.itemLabel, partNo: line.partNo, material: line.material,
      quantity: line.quantity, unit: line.unit, drawings: [],
    });
    loadedDimensions.current = '';
  };
  const chooseLine = (lineNo: number) => {
    if (!selectedSource || !books) return;
    const line = qualitySourceLines(selectedSource, books.masters).find((candidate) => candidate.lineNo === lineNo);
    if (!line) return;
    const { itemId: _oldItem, ...withoutItem } = draft;
    setDraft({ ...withoutItem, sourceLineNo: line.lineNo, ...(line.itemId ? { itemId: line.itemId } : {}), partName: line.itemLabel, partNo: line.partNo, material: line.material, quantity: line.quantity, unit: line.unit, drawings: [] });
    loadedDimensions.current = '';
  };
  const chooseType = (type: QualityReportType) => {
    const preset = presetOf(type);
    setDraft({ ...draft, reportType: type, process: preset.process, details: structuredClone(preset.details) });
    loadedDimensions.current = '';
    setProblem(undefined);
    setNotice(undefined);
  };
  const changeRow = (index: number, key: keyof QualityInspectionRow, value: string) => {
    patch('details', draft.details.map((row, i) => i === index ? { ...row, [key]: value } : row));
  };
  const toggleDrawing = (drawing: (typeof drawings)[number]) => {
    const selected = draft.drawings.some((row) => row.id === drawing.id);
    patch('drawings', selected ? draft.drawings.filter((row) => row.id !== drawing.id) : [...draft.drawings, drawing]);
  };

  const saveDraft = async (navigateAfterSave = true): Promise<QualityReport | undefined> => {
    if (!service || !companyId || busy) return undefined;
    if (!draft.sourceVoucherId || draft.sourceLineNo < 1 || (draft.sourceKind !== 'stockJournal' && !draft.partyId)) { setProblem('Choose a customer and its posted invoice / delivery challan, or a posted Stock Journal with an inward item line.'); return undefined; }
    if (!draft.batchNo.trim()) { setProblem('Enter the batch number. One report covers one batch.'); return undefined; }
    if (!draft.quantity.trim() || !Number.isFinite(Number(draft.quantity)) || Number(draft.quantity) <= 0) { setProblem('Enter a batch quantity above zero.'); return undefined; }
    if (!selectedLine) { setProblem('Choose the source-document line for this batch.'); return undefined; }
    const alreadyReported = reports.filter((report) => report.id !== draft.id && report.sourceVoucherId === draft.sourceVoucherId && report.sourceLineNo === draft.sourceLineNo).reduce((sum, report) => sum + Number(report.quantity), 0);
    if (alreadyReported + Number(draft.quantity) > Number(selectedLine.quantity)) { setProblem('Batch quantities for this source line cannot exceed its source-document quantity.'); return undefined; }
    setBusy(true); setProblem(undefined); setNotice(undefined);
    try {
      const result = await service.saveDraft(companyId, { ...draft, batchNo: draft.batchNo.trim() });
      if (!result.ok) { setProblem(result.message); return undefined; }
      setReports((old) => [result.value, ...old.filter((report) => report.id !== result.value.id)]);
      setNotice(`Draft ${result.value.reportNo} saved.`);
      if (mode === 'create' && navigateAfterSave) app.replace({ type: 'quality-reports', mode: 'alter', id: result.value.id });
      return result.value;
    } finally { setBusy(false); }
  };
  const issueReport = async () => {
    if (!service || !companyId || busy || readOnly) return;
    const saved = await saveDraft(false);
    if (!saved) return;
    setBusy(true); setProblem(undefined);
    try {
      const result = await service.issue(companyId, saved.id);
      if (!result.ok) { setProblem(result.message); return; }
      setReports((old) => old.map((report) => report.id === result.value.id ? result.value : report));
      setDraft(asDraft(result.value));
      setNotice(`${result.value.reportNo} issued and locked.`);
      if (mode === 'create') app.replace({ type: 'quality-reports', mode: 'display', id: result.value.id });
    } finally { setBusy(false); }
  };

  if (!books) return <p class="empty">Open a company to use quality reports.</p>;
  if (!service) return <p class="empty">Quality reports need an online or local quality-report store.</p>;

  if (mode === 'list') {
    const needle = query.trim().toLocaleLowerCase();
    const visible = reports.filter((report) => [report.reportNo, report.customerName, sourceKindLabel(report.sourceKind), report.sourceNumber, report.partName, report.partNo, report.batchNo, report.heatNo, presetOf(report.reportType).label].join(' ').toLocaleLowerCase().includes(needle));
    return (
      <section class="screen quality-screen" aria-labelledby="quality-title" data-testid="quality-reports">
        <div class="quality-screen-head"><div><h1 id="quality-title">Test Certificates &amp; PDIR Reports</h1><p class="lede">One report per batch, linked to a customer document or inward Stock Journal.</p></div><button class="button primary" type="button" onClick={() => app.navigate({ type: 'quality-reports', mode: 'create' })}>Create report</button></div>
        {problem && <p class="notice error" role="alert">{problem}</p>}
        <input class="field-input quality-search" aria-label="Search quality reports" placeholder="Search report, customer, reference, part, batch or heat number" value={query} onInput={(e) => setQuery((e.target as HTMLInputElement).value)} />
        {loading ? <p class="empty">Loading quality reports…</p> : visible.length === 0 ? <p class="empty">{reports.length ? 'No reports match that search.' : 'No quality reports yet.'}</p> : (
          <div class="quality-list" role="table" aria-label="Quality reports">
            <div class="quality-list-row quality-list-head" role="row"><span>Report No. / Date</span><span>Customer</span><span>Reference Document</span><span>Part / Batch</span><span>Type / Status</span></div>
            {visible.map((report) => (
              <button type="button" class="quality-list-row" role="row" key={report.id} onClick={() => app.navigate({ type: 'quality-reports', mode: report.status === 'issued' ? 'display' : 'alter', id: report.id })}>
                <span><strong>{report.reportNo}</strong><small>{formatDate(report.reportDate)}</small></span>
                <span>{report.customerName || 'No customer'}</span>
                <span>{sourceKindLabel(report.sourceKind)} {report.sourceNumber}</span>
                <span>{report.partName}<small>Batch {report.batchNo}{report.heatNo ? ` · Heat ${report.heatNo}` : ''}</small></span>
                <span>{presetOf(report.reportType).label}<small class={report.status === 'issued' ? 'quality-issued' : 'quality-draft'}>{report.status.toUpperCase()}</small></span>
              </button>
            ))}
          </div>
        )}
      </section>
    );
  }

  if ((mode === 'display' || mode === 'alter') && !currentReport) return <p class="empty">{loading ? 'Loading report…' : 'That quality report could not be found.'}</p>;
  const currentTitle = currentReport?.reportNo ?? 'New quality report';
  const sourceLabel = sourceKindLabel(draft.sourceKind);
  const showSpec = draft.reportType === 'dimensional-inspection' || draft.details.some((row) => row.specification || row.result);
  const updatedPrintDoc = currentReport ? reportDoc({ ...currentReport, ...draft }) : undefined;

  return (
    <section class="screen form-screen quality-editor" aria-labelledby="quality-editor-title" data-testid="quality-editor">
      <div class="quality-screen-head"><div><h1 id="quality-editor-title">{mode === 'create' ? 'Create Quality Report' : readOnly ? `Quality Report · ${currentTitle}` : `Alter Quality Report · ${currentTitle}`}</h1><p class="lede">{currentReport ? `${currentReport.reportNo} · ${currentReport.status.toUpperCase()}` : 'A separate inspection record for one batch; it does not change stock or accounts.'}</p></div><button class="button" type="button" onClick={() => app.navigate({ type: 'quality-reports', mode: 'list' })}>Back to reports</button></div>
      {currentReport?.status === 'issued' && <p class="notice" role="status">Issued reports are locked. Make a new report if a correction is needed.</p>}
      {problem && <p class="notice error" role="alert">{problem}</p>}
      {notice && <p class="notice" role="status">{notice}</p>}
      {loading && mode !== 'create' ? <p class="empty">Loading report…</p> : (
        <>
          <div class="quality-form-section">
            <h2>Report Reference</h2>
            <div class="quality-source-toggle" role="group" aria-label="Report source">
              <button class={`button${sourceMode === 'customer' ? ' primary' : ''}`} type="button" aria-pressed={sourceMode === 'customer'} disabled={readOnly || busy || !!currentReport} onClick={() => chooseSourceMode('customer')}>Customer transaction</button>
              <button class={`button${sourceMode === 'stockJournal' ? ' primary' : ''}`} type="button" aria-pressed={sourceMode === 'stockJournal'} disabled={readOnly || busy || !!currentReport} onClick={() => chooseSourceMode('stockJournal')}>Stock Journal inward</button>
            </div>
            <div class="quality-form-grid">
              {sourceMode === 'customer' ? <label>Customer{currentReport ? <input class="field-input" value={draft.customerName} readonly /> : <select class="field-input" value={draft.partyId} disabled={readOnly || busy} onChange={(e) => chooseCustomer((e.target as HTMLSelectElement).value)}><option value="">Choose customer first…</option>{customers.map((customer) => <option value={customer.id}>{customer.name}</option>)}</select>}</label> : <label>Customer<input class="field-input" value="Not applicable for Stock Journal" readonly /></label>}
              <label>Report number<input class="field-input" value={currentReport?.reportNo ?? 'Assigned when saved'} readonly /></label>
              <label>Report date<input class="field-input" type="date" value={draft.reportDate} disabled={readOnly || busy || !!currentReport} onInput={(e) => patch('reportDate', (e.target as HTMLInputElement).value)} /></label>
              <label>Report type<select class="field-input" value={draft.reportType} disabled={readOnly || busy} onChange={(e) => chooseType((e.target as HTMLSelectElement).value as QualityReportType)}>{QUALITY_PRESETS.map((preset) => <option value={preset.value}>{preset.label}</option>)}</select></label>
              <label>{sourceMode === 'stockJournal' ? 'Ref. Doc. — Stock Journal' : 'Ref. Doc. — Invoice / Delivery Challan'}<select class="field-input" value={draft.sourceVoucherId} disabled={readOnly || busy || (sourceMode === 'customer' && !draft.partyId)} onChange={(e) => chooseSource((e.target as HTMLSelectElement).value)}><option value="">{sourceMode === 'stockJournal' ? 'Choose posted Stock Journal…' : draft.partyId ? 'Choose posted document…' : 'Choose customer first…'}</option>{availableSourceVouchers.map((voucher) => <option value={voucher.id}>{sourceKindLabel(books.masters.voucherType(voucher.voucherTypeId)?.baseKind === 'stockJournal' ? 'stockJournal' : books.masters.voucherType(voucher.voucherTypeId)?.baseKind === 'deliveryChallan' ? 'deliveryChallan' : 'sales')} {voucher.number} · {formatDate(voucher.date)}</option>)}</select></label>
              <label>Source line<select class="field-input" value={draft.sourceLineNo || ''} disabled={readOnly || busy || !selectedSource} onChange={(e) => chooseLine(Number((e.target as HTMLSelectElement).value))}><option value="">Choose one item / line…</option>{sourceLines.map((line) => <option value={line.lineNo}>Line {line.lineNo} · {line.itemLabel} · {line.quantity} {line.unit}</option>)}</select></label>
              <label class="quality-wide">Customer address<textarea class="field-input" rows={2} value={draft.customerAddress} readOnly /></label>
            </div>
            <p class="field-hint">Printed header reference: {draft.sourceVoucherId ? `${sourceLabel} ${draft.sourceNumber}` : sourceMode === 'stockJournal' ? 'Choose a posted Stock Journal above. Only inward item lines are available.' : 'Choose an invoice or delivery challan above.'}</p>
          </div>

          <div class="quality-form-section">
            <h2>Part &amp; Batch</h2>
            <div class="quality-form-grid">
              <label>Part name<input class="field-input" value={draft.partName} disabled={readOnly || busy} onInput={(e) => patch('partName', (e.target as HTMLInputElement).value)} /></label>
              <label>Part no.<input class="field-input" value={draft.partNo} disabled={readOnly || busy} onInput={(e) => patch('partNo', (e.target as HTMLInputElement).value)} /></label>
              <label>Material<input class="field-input" value={draft.material} disabled={readOnly || busy} onInput={(e) => patch('material', (e.target as HTMLInputElement).value)} /></label>
              <label>Batch no.<input class="field-input" required value={draft.batchNo} disabled={readOnly || busy} onInput={(e) => patch('batchNo', (e.target as HTMLInputElement).value)} /></label>
              <label>Quantity<input class="field-input" inputMode="decimal" value={draft.quantity} disabled={readOnly || busy} onInput={(e) => patch('quantity', (e.target as HTMLInputElement).value)} /></label>
              <label>Unit<input class="field-input" value={draft.unit} disabled={readOnly || busy} onInput={(e) => patch('unit', (e.target as HTMLInputElement).value)} /></label>
              <label>Heat no.<input class="field-input" value={draft.heatNo} disabled={readOnly || busy} onInput={(e) => patch('heatNo', (e.target as HTMLInputElement).value)} /></label>
              <label>Standard<input class="field-input" value={draft.standard} disabled={readOnly || busy} onInput={(e) => patch('standard', (e.target as HTMLInputElement).value)} /></label>
              <label>Process<input class="field-input" value={draft.process} disabled={readOnly || busy} onInput={(e) => patch('process', (e.target as HTMLInputElement).value)} /></label>
            </div>
          </div>

          {draft.itemId && (
            <div class="quality-form-section">
              <h2>Item Drawings</h2>
              {drawings.length === 0 ? <p class="field-hint">No JCAD drawings are linked to this item.</p> : <div class="quality-drawing-options">{drawings.map((drawing) => <label key={drawing.id}><input type="checkbox" checked={draft.drawings.some((selected) => selected.id === drawing.id)} disabled={readOnly || busy} onChange={() => toggleDrawing(drawing)} /> <span>{drawing.name}<small>Updated {formatDate(drawing.updatedAt.slice(0, 10))}</small></span></label>)}</div>}
              <p class="field-hint">Selected drawing names and timestamps are saved with the report reference.</p>
            </div>
          )}

          <div class="quality-form-section">
            <div class="quality-section-head"><h2>Test / Inspection Details</h2>{!readOnly && <button class="button" type="button" disabled={busy} onClick={() => patch('details', [...draft.details, { parameter: '', observation: '' }])}>Add parameter</button>}</div>
            <div class="quality-detail-editor" role="table" aria-label="Report inspection details">
              <div class="quality-detail-row quality-detail-heading" role="row"><span>S.No.</span><span>Parameter</span>{showSpec && <span>Specification</span>}<span>Observation</span>{showSpec && <span>Result</span>}{!readOnly && <span />}</div>
              {draft.details.map((row, index) => <div class="quality-detail-row" role="row" key={index}>
                <span>{index + 1}</span>
                <input class="field-input" aria-label={`Parameter ${index + 1}`} value={row.parameter} disabled={readOnly || busy} onInput={(e) => changeRow(index, 'parameter', (e.target as HTMLInputElement).value)} />
                {showSpec && <input class="field-input" aria-label={`Specification ${index + 1}`} value={row.specification ?? ''} disabled={readOnly || busy} onInput={(e) => changeRow(index, 'specification', (e.target as HTMLInputElement).value)} />}
                <input class="field-input" aria-label={`Observation ${index + 1}`} value={row.observation} disabled={readOnly || busy} onInput={(e) => changeRow(index, 'observation', (e.target as HTMLInputElement).value)} />
                {showSpec && <input class="field-input" aria-label={`Result ${index + 1}`} value={row.result ?? ''} disabled={readOnly || busy} onInput={(e) => changeRow(index, 'result', (e.target as HTMLInputElement).value)} />}
                {!readOnly && <button class="button quiet" type="button" disabled={busy} aria-label={`Remove inspection row ${index + 1}`} onClick={() => patch('details', draft.details.filter((_, rowIndex) => rowIndex !== index))}>Remove</button>}
              </div>)}
              {draft.details.length === 0 && <p class="empty">No inspection parameters yet. For dimensional inspection, define the item form in Item Master first.</p>}
            </div>
          </div>

          <div class="quality-form-section">
            <h2>Remarks</h2>
            <textarea class="field-input" rows={3} value={draft.remarks} disabled={readOnly || busy} onInput={(e) => patch('remarks', (e.target as HTMLTextAreaElement).value)} />
          </div>

          <div class="toolbar quality-actions">
            {!readOnly && <button class="button" type="button" disabled={busy} onClick={() => void saveDraft()}>{busy ? 'Saving…' : 'Save draft'}</button>}
            {!readOnly && <button class="button primary" type="button" disabled={busy} onClick={() => void issueReport()}>{busy ? 'Issuing…' : 'Issue & lock report'}</button>}
            {currentReport && updatedPrintDoc && <button class="button" type="button" disabled={busy} onClick={() => print.printCopy(updatedPrintDoc)}>Print / Save PDF</button>}
          </div>
          <p class="field-hint quality-footer">Issued reports are permanent records. A correction should be made as a new report for the same batch.</p>
        </>
      )}
    </section>
  );
}
