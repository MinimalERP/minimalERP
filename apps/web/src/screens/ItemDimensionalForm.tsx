import type { DimensionalCharacteristic, QualityReportsService } from '@minimalerp/ports';
import { useEffect, useState } from 'preact/hooks';

const blank = (): DimensionalCharacteristic => ({ name: '', nominal: '', tolerancePlus: '', toleranceMinus: '', unit: 'mm' });

export function ItemDimensionalForm({
  service,
  companyId,
  itemId,
  itemLabel,
  editable,
}: {
  readonly service: QualityReportsService;
  readonly companyId: string;
  readonly itemId: string;
  readonly itemLabel: string;
  readonly editable: boolean;
}) {
  const [rows, setRows] = useState<readonly DimensionalCharacteristic[] | undefined>(undefined);
  const [saved, setSaved] = useState<readonly DimensionalCharacteristic[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | undefined>(undefined);

  useEffect(() => {
    let live = true;
    void service.dimensionalForm(companyId, itemId).then((result) => {
      if (!live) return;
      if (result.ok) {
        setRows(result.value);
        setSaved(result.value);
      } else {
        setRows([]);
        setMessage(result.message);
      }
    });
    return () => { live = false; };
  }, [service, companyId, itemId]);

  if (rows === undefined) return <p class="field-hint">Loading the dimensional inspection form…</p>;
  const dirty = JSON.stringify(rows) !== JSON.stringify(saved);
  const change = (index: number, key: keyof DimensionalCharacteristic, value: string) => {
    setRows(rows.map((row, i) => i === index ? { ...row, [key]: value } : row));
    setMessage(undefined);
  };
  const save = async () => {
    if (busy || !dirty) return;
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await service.saveDimensionalForm(companyId, itemId, rows.filter((row) => row.name.trim() !== ''));
      if (!result.ok) return setMessage(result.message);
      const kept = rows.filter((row) => row.name.trim() !== '');
      setRows(kept);
      setSaved(kept);
      setMessage('Dimensional form saved. It will prefill dimensional inspection reports for this item.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section class="item-dimensions" aria-labelledby="item-dimensions-title" data-testid="item-dimensions">
      <div class="item-dimensions-head">
        <div>
          <h2 id="item-dimensions-title">Dimensional Inspection Form</h2>
          <p class="field-hint">Saved on {itemLabel}. These dimensions can be copied into a batch inspection report.</p>
        </div>
        {editable && <button type="button" class="button" disabled={busy || !dirty} onClick={() => void save()}>{busy ? 'Saving…' : 'Save dimensions'}</button>}
      </div>
      {message && <p class={`notice${message.includes('saved') ? '' : ' error'}`} role={message.includes('saved') ? 'status' : 'alert'}>{message}</p>}
      {rows.length > 0 && (
        <div class="item-dimension-grid" role="table" aria-label="Dimensional inspection form">
          <div class="item-dimension-row item-dimension-heading" role="row">
            <span role="columnheader">Dimension / Feature</span><span role="columnheader">Nominal</span><span role="columnheader">+ Tolerance</span><span role="columnheader">− Tolerance</span><span role="columnheader">Unit</span>
            {editable && <span aria-hidden="true" />}
          </div>
          {rows.map((row, index) => (
            <div class="item-dimension-row" role="row" key={index}>
              {(['name', 'nominal', 'tolerancePlus', 'toleranceMinus', 'unit'] as const).map((key) => (
                <input
                  key={key}
                  class="field-input"
                  aria-label={`${row.name || `Dimension ${index + 1}`} ${key === 'name' ? 'name' : key === 'nominal' ? 'nominal size' : key === 'tolerancePlus' ? 'plus tolerance' : key === 'toleranceMinus' ? 'minus tolerance' : 'unit'}`}
                  placeholder={key === 'name' ? 'Length / diameter' : key === 'nominal' ? 'Nominal' : key === 'tolerancePlus' ? '+ tolerance' : key === 'toleranceMinus' ? '− tolerance' : 'mm'}
                  value={row[key]}
                  disabled={!editable || busy}
                  maxLength={key === 'name' ? 120 : key === 'unit' ? 20 : 60}
                  onInput={(event) => change(index, key, (event.target as HTMLInputElement).value)}
                />
              ))}
              {editable && <button type="button" class="button quiet" disabled={busy} aria-label={`Remove ${row.name || 'dimension'}`} onClick={() => setRows(rows.filter((_, i) => i !== index))}>Remove</button>}
            </div>
          ))}
        </div>
      )}
      {rows.length === 0 && <p class="empty">No dimensions are defined for this item yet.</p>}
      {editable && (
        <div class="item-dimensions-actions">
          <button type="button" class="button" disabled={busy} onClick={() => setRows([...rows, blank()])}>Add dimension</button>
          {dirty && <span class="field-hint">Save the form to use it in new dimensional reports.</span>}
        </div>
      )}
    </section>
  );
}
