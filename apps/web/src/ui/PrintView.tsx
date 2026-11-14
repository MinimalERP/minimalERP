import type { PrintLayouts } from '@minimalerp/ports';
import { useLayoutEffect, useRef } from 'preact/hooks';
import type { PrintAddress, PrintParty, PrintCompany, LedgerDoc, InvoiceDoc, StockDoc, ReportDoc, DocketDoc, QualityReportDoc, PrintDoc, PaymentStatus } from './printDocs';
import { layoutFor, renderLayout } from './printTemplate';
import { amountInWords } from './words';
import { formatAmount, formatDate } from '../vouchers/format';

/**
 * What a printed page shows, hidden on screen and revealed only by `@media print` (see `print.css`), one `.print-copy`
 * per label — Original / Duplicate / Triplicate / Extra Copy for a voucher, a single unlabelled page for a report.
 * Every figure here is one already computed on screen (the preview the voucher/report already shows): this never
 * recomputes GST, a total or a balance — it only lays out numbers the screen has already checked.
 */

export type { PrintAddress, PrintParty, PrintCompany, LedgerDoc, InvoiceDoc, StockDoc, ReportDoc, DocketDoc, QualityReportDoc, PrintDoc, PaymentStatus } from './printDocs';


const words = (s: string | undefined): string[] | undefined => (s && s.trim() !== '' ? s.split('\n') : undefined);

function AddressBlock({ label, address, gstin }: { label: string; address: PrintAddress | undefined; gstin?: string | undefined }) {
  if (!address) return null;
  const bits = [address.lines, [address.stateCode, address.pincode].filter(Boolean).join(' – '), address.country].filter((s) => s && s.trim() !== '');
  return (
    <div>
      <div class="label">{label}</div>
      {address.name && <div class="pname">{address.name}</div>}
      {bits.map((b, i) => (
        <div key={i}>{b}</div>
      ))}
      {gstin && <div>GSTIN: {gstin}</div>}
    </div>
  );
}

function Narration({ text }: { text: string }) {
  return (
    <p class="inv-narration ruled">
      <span class="label">Narration:</span> {text}
    </p>
  );
}

function CompanyBlock({ company }: { company: PrintCompany }) {
  return (
    <div class="inv-company">
      <div class="name">{company.name}</div>
      {company.address && <div>{company.address}</div>}
      {company.gstin && <div>GSTIN: {company.gstin}</div>}
      {(company.phone || company.email) && (
        <div>
          {company.phone}
          {company.phone && company.email && ' · '}
          {company.email}
        </div>
      )}
    </div>
  );
}

function QualityReportBody({ doc, company }: { doc: QualityReportDoc; company: PrintCompany }) {
  const hasSpec = doc.details.some((row) => row.specification || row.result);
  return (
    <article class="quality-report-page">
      <div class="inv-head quality-head">
        <CompanyBlock company={company} />
        <div class="inv-doc">
          <div class="title">TEST REPORT</div>
          <div class="quality-copy-label">{doc.state === 'issued' ? 'ORIGINAL' : 'DRAFT'}</div>
          <table>
            <tbody>
              <tr><td>No.</td><td>{doc.reportNo}</td></tr>
              <tr><td>Date</td><td>{formatDate(doc.date)}</td></tr>
              <tr><td>Ref. Doc.</td><td>{doc.referenceDoc}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
      <div class="inv-title-centre quality-title">{doc.title}</div>
      <table class="quality-facts">
        <tbody>
          {doc.customer ? <>
            <tr><th>Customer</th><td>{doc.customer}</td><th>Report Date</th><td>{formatDate(doc.date)}</td></tr>
            <tr><th>Address</th><td class="quality-address">{doc.address}</td><th>Process</th><td>{doc.process}</td></tr>
          </> : <tr><th>Report Date</th><td>{formatDate(doc.date)}</td><th>Process</th><td>{doc.process}</td></tr>}
          <tr><th>Part Name</th><td>{doc.partName}</td><th>Material</th><td>{doc.material}</td></tr>
          <tr><th>Part No.</th><td>{doc.partNo}</td><th>Quantity</th><td>{doc.quantity} {doc.unit}</td></tr>
          <tr><th>Batch No.</th><td>{doc.batchNo}</td><th>Heat No.</th><td>{doc.heatNo}</td></tr>
          <tr><th>Standard</th><td colSpan={3}>{doc.standard}</td></tr>
        </tbody>
      </table>
      <div class="quality-section-label">TEST / INSPECTION DETAILS</div>
      <table class="items quality-details">
        <thead>
          <tr>
            <th class="sno">S.No.</th>
            <th>Parameter</th>
            {hasSpec && <th>Specification</th>}
            <th>Observation</th>
            {hasSpec && <th>Result</th>}
          </tr>
        </thead>
        <tbody>
          {doc.details.map((row, index) => (
            <tr key={index}>
              <td class="sno">{index + 1}</td>
              <td>{row.parameter}</td>
              {hasSpec && <td>{row.specification}</td>}
              <td>{row.observation}</td>
              {hasSpec && <td>{row.result}</td>}
            </tr>
          ))}
          {doc.details.length === 0 && <tr><td colSpan={hasSpec ? 5 : 3}>No inspection details entered.</td></tr>}
        </tbody>
      </table>
      {doc.drawings.length > 0 && (
        <div class="quality-drawings">
          <strong>DRAWING REFERENCE</strong>
          {doc.drawings.map((drawing, index) => <div key={index}>{drawing.name} <span>{drawing.updatedAt ? `· updated ${formatDate(drawing.updatedAt.slice(0, 10))}` : ''}</span></div>)}
        </div>
      )}
      <table class="quality-remarks"><tbody><tr><th>REMARKS</th></tr><tr><td>{doc.remarks}</td></tr></tbody></table>
      <div class="quality-sign">
        <div class="quality-for-company">For {company.name}</div>
        <div class="quality-sign-line">Authorised Signatory</div>
      </div>
    </article>
  );
}

function CompanyHead({
  company,
  docTitle,
  copyLabel,
  numberLabel = 'No.',
  number,
  date,
  poNo,
  poLabel = 'PO No.',
  titleCentred,
  ewayBillNo,
  dcNo,
}: {
  company: PrintCompany;
  docTitle: string;
  copyLabel: string | undefined;
  numberLabel?: string | undefined;
  number: string;
  date: string;
  poNo?: string | undefined;
  poLabel?: string | undefined;
  titleCentred?: boolean | undefined;
  ewayBillNo?: string | undefined;
  dcNo?: string | undefined;
}) {
  return (
    <>
    {titleCentred && (
      <div class="inv-title-centre" data-testid="print-title-centre">
        {docTitle}
      </div>
    )}
    <div class="inv-head">
      <CompanyBlock company={company} />
      <div class="inv-doc">
        {!titleCentred && <div class="title">{docTitle}</div>}
        {copyLabel && <div class="copy-label">{copyLabel}</div>}
        <table>
          <tbody>
            <tr>
              <td>{numberLabel}</td>
              <td>{number}</td>
            </tr>
            <tr>
              <td>Date</td>
              <td>{formatDate(date)}</td>
            </tr>
            {poNo && (
              <tr>
                <td>{poLabel}</td>
                <td>{poNo}</td>
              </tr>
            )}
            {ewayBillNo && (
              <tr>
                <td>E-way Bill No.</td>
                <td>{ewayBillNo}</td>
              </tr>
            )}
            {dcNo && (
              <tr>
                <td>DC No.</td>
                <td>{dcNo}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
    </>
  );
}

function BankAndSign({ company }: { company: PrintCompany }) {
  const hasBank = company.bankName || company.bankAccountNo || company.bankIfsc || company.bankBranch;
  const terms = words(company.invoiceTerms);
  return (
    <>
      {(hasBank || company.invoiceNote || terms) && (
        <div class="inv-foot">
          <div class="bank">
            {hasBank && (
              <>
                <div class="label">Bank details</div>
                {company.bankName && <div>{company.bankName}</div>}
                {company.bankAccountNo && <div>A/c No. {company.bankAccountNo}</div>}
                {company.bankIfsc && <div>IFSC {company.bankIfsc}</div>}
                {company.bankBranch && <div>{company.bankBranch}</div>}
              </>
            )}
            {company.invoiceNote && <div class="thanks">{company.invoiceNote}</div>}
          </div>
          {terms && (
            <div class="terms">
              <div class="label">Terms</div>
              <ol>
                {terms.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
      <div class="inv-sign">
        <div>
          <div class="for-company">For {company.name}</div>
          <div class="sign-line">Authorised Signatory</div>
        </div>
      </div>
    </>
  );
}

/**
 * A returnable challan's foot: its own terms across the page (never the invoice's, and no bank details — nothing is to be paid), then the
 * receiver's signature for the goods beside ours.
 */
function ReturnableFoot({ company, returnable }: { company: PrintCompany; returnable: NonNullable<InvoiceDoc['returnable']> }) {
  return (
    <>
      {returnable.terms.length > 0 && (
        <div class="inv-foot">
          <div class="terms wide" data-testid="print-challan-terms">
            <div class="label">Terms &amp; Conditions</div>
            <ol>
              {returnable.terms.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ol>
          </div>
        </div>
      )}
      <div class="inv-sign two">
        {returnable.acknowledge ? (
          <div data-testid="print-receiver-sign">
            <div class="for-company">Received the above goods in good condition</div>
            <div class="sign-line">Receiver's Signature, Stamp &amp; Date</div>
          </div>
        ) : (
          <div />
        )}
        <div>
          <div class="for-company">For {company.name}</div>
          <div class="sign-line">Authorised Signatory</div>
        </div>
      </div>
    </>
  );
}

/** The foot of a document with terms of its own (a sales order, quotation, or supplier document): its terms across the page — no bank details or thank-you note. */
function OwnTermsFoot({ company, terms }: { company: PrintCompany; terms: readonly string[] }) {
  return (
    <>
      {terms.length > 0 && (
        <div class="inv-foot">
          <div class="terms wide" data-testid="print-own-terms">
            <div class="label">Terms &amp; Conditions</div>
            <ol>
              {terms.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ol>
          </div>
        </div>
      )}
      <div class="inv-sign">
        <div>
          <div class="for-company">For {company.name}</div>
          <div class="sign-line">Authorised Signatory</div>
        </div>
      </div>
    </>
  );
}

function LedgerBody({ doc, company, copyLabel }: { doc: LedgerDoc; company: PrintCompany; copyLabel: string | undefined }) {
  return (
    <>
      <CompanyHead company={company} docTitle={doc.docTitle} copyLabel={copyLabel} number={doc.number} date={doc.date} />
      <table class="items">
        <thead>
          <tr>
            <th class="center sno">S.No.</th>
            <th>Particulars</th>
            <th class="center">Dr / Cr</th>
            <th class="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((l, i) => (
            <tr key={i}>
              <td class="center sno">{i + 1}</td>
              <td>{l.ledger}</td>
              <td class="center">{l.side === 'debit' ? 'Dr' : 'Cr'}</td>
              <td class="num">{formatAmount(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {doc.narration && <Narration text={doc.narration} />}
      <BankAndSign company={company} />
    </>
  );
}

/** Where a bill stands, as a payment reminder's copy of the invoice shows it under the totals. */
function PaymentStatusBox({ status }: { status: PaymentStatus }) {
  const cells: [string, string][] = [
    ['Invoice amount', formatAmount(status.amount)],
    ['Received', formatAmount(status.received)],
    ['Balance due', `₹ ${formatAmount(status.pending)}`],
    ['Due on', formatDate(status.dueDate)],
    ['Overdue', status.daysOverdue > 0 ? `${status.daysOverdue} days` : 'Not yet due'],
  ];
  return (
    <div class="pay-status" data-testid="print-payment-status">
      <div class="pay-status-title">Payment status — as on {formatDate(status.asOn)}</div>
      <div class="pay-status-cells">
        {cells.map(([k, v]) => (
          <div key={k}>
            <div class="label">{k}</div>
            <div class="value">{v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function InvoiceBody({ doc, company, copyLabel }: { doc: InvoiceDoc; company: PrintCompany; copyLabel: string | undefined }) {
  const sameAsBilling = !doc.party.shipTo;
  return (
    <>
      <CompanyHead company={company} docTitle={doc.docTitle} copyLabel={copyLabel} numberLabel={doc.numberLabel} number={doc.number} date={doc.date} poNo={doc.poNo} poLabel={doc.poLabel} titleCentred={doc.titleCentred} ewayBillNo={doc.ewayBillNo} dcNo={doc.dcNo} />
      <div class="inv-parties">
        <AddressBlock label={doc.party.label ?? 'Bill To'} address={{ name: doc.party.name, ...doc.party.billTo }} gstin={doc.party.gstin} />
        <AddressBlock label={doc.returnable?.acknowledge ? 'Deliver To' : 'Ship To'} address={sameAsBilling ? { name: doc.party.name, ...doc.party.billTo } : { name: doc.party.name, ...doc.party.shipTo }} />
      </div>
      {doc.placeOfSupply && (
        <div class="inv-pos">
          <span class="label">Place of Supply:</span> {doc.placeOfSupply}
        </div>
      )}
      <table class="items">
        <thead>
          <tr>
            <th class="center sno">S.No.</th>
            <th>Description</th>
            <th class="center">HSN</th>
            <th class="num">Qty</th>
            <th class="num">Rate</th>
            {doc.gst && <th class="num">GST%</th>}
            <th class="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((l, i) => (
            <tr key={i}>
              <td class="center sno">{i + 1}</td>
              <td style={{ whiteSpace: 'pre-line' }}>{l.desc}</td>
              <td class="center">{l.hsn}</td>
              <td class="num">{l.qty}</td>
              <td class="num">{l.rate}</td>
              {doc.gst && <td class="num">{l.gstRate ? `${l.gstRate}%` : ''}</td>}
              <td class="num">{formatAmount(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div class="inv-totals">
        <div class="amount-words">
          <div class="label">{doc.returnable ? 'Value in Words' : 'Amount in Words'}</div>
          {amountInWords(doc.grandTotal)}
        </div>
        <table>
          <tbody>
            <tr>
              <td>Subtotal</td>
              <td>{formatAmount(doc.subtotal)}</td>
            </tr>
            {doc.gst && doc.gst.cgst > 0n && (
              <tr>
                <td>CGST</td>
                <td>{formatAmount(doc.gst.cgst)}</td>
              </tr>
            )}
            {doc.gst && doc.gst.sgst > 0n && (
              <tr>
                <td>SGST</td>
                <td>{formatAmount(doc.gst.sgst)}</td>
              </tr>
            )}
            {doc.gst && doc.gst.igst > 0n && (
              <tr>
                <td>IGST</td>
                <td>{formatAmount(doc.gst.igst)}</td>
              </tr>
            )}
            {doc.roundOff !== undefined && doc.roundOff !== 0n && (
              <tr>
                <td>Round Off</td>
                <td>{doc.roundOff < 0n ? '(-) ' : ''}{formatAmount(doc.roundOff < 0n ? -doc.roundOff : doc.roundOff)}</td>
              </tr>
            )}
            <tr class="grand">
              <td>{doc.returnable ? 'Total Value' : 'Grand Total'}</td>
              <td>₹ {formatAmount(doc.grandTotal)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {doc.narration && <Narration text={doc.narration} />}
      {doc.paymentStatus && <PaymentStatusBox status={doc.paymentStatus} />}
      {doc.returnable ? <ReturnableFoot company={company} returnable={doc.returnable} /> : doc.ownTerms ? <OwnTermsFoot company={company} terms={doc.ownTerms} /> : <BankAndSign company={company} />}
    </>
  );
}

function StockBody({ doc, company, copyLabel }: { doc: StockDoc; company: PrintCompany; copyLabel: string | undefined }) {
  return (
    <>
      <CompanyHead company={company} docTitle={doc.docTitle} copyLabel={copyLabel} number={doc.number} date={doc.date} />
      <table class="items">
        <thead>
          <tr>
            <th class="center sno">S.No.</th>
            <th>Item</th>
            <th>Godown</th>
            <th class="center">In / Out</th>
            <th class="num">Qty</th>
            <th class="num">Value</th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((l, i) => (
            <tr key={i}>
              <td class="center sno">{i + 1}</td>
              <td>{l.item}</td>
              <td>{l.warehouse}</td>
              <td class="center">{l.direction === 'in' ? 'In' : 'Out'}</td>
              <td class="num">{l.qty}</td>
              <td class="num">{formatAmount(l.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {doc.narration && <Narration text={doc.narration} />}
    </>
  );
}

function Parties({ party }: { party: PrintParty }) {
  return (
    <div class="inv-parties">
      <AddressBlock label="Bill To" address={{ name: party.name, ...party.billTo }} gstin={party.gstin} />
      <AddressBlock label="Ship To" address={{ name: party.name, ...(party.shipTo ?? party.billTo) }} />
    </div>
  );
}

/** A docket's heading, centred like a report's: the company, then the docket, its number and date. */
function DocketHead({ doc, company, part }: { doc: DocketDoc; company: PrintCompany; part?: string }) {
  return (
    <div class="rpt-head" data-testid="print-docket-head">
      <div class="rpt-company">{company.name}</div>
      {(company.address || company.gstin) && <div class="rpt-company-line">{[company.address, company.gstin ? `GSTIN: ${company.gstin}` : ''].filter(Boolean).join(' · ')}</div>}
      <div class="docket-title">DISPATCH DOCKET</div>
      {part && <div class="name">{part}</div>}
      <div>{`Dispatch No. ${doc.number} · Date ${formatDate(doc.date)}`}</div>
    </div>
  );
}

/** Dispatch docket, page one: who it goes to, the invoices it carries and how — and, on a one-page docket, the items too. */
function DocketPageOne({ doc, company }: { doc: DocketDoc; company: PrintCompany }) {
  return (
    <>
      <DocketHead doc={doc} company={company} />
      <Parties party={doc.party} />
      <div class="docket-label">Invoices Included</div>
      <table class="items">
        <thead>
          <tr>
            <th class="center sno">S.No.</th>
            <th>Invoice No.</th>
            <th>Date</th>
            <th>PO No.</th>
          </tr>
        </thead>
        <tbody>
          {doc.invoices.map((inv, i) => (
            <tr key={i}>
              <td class="center sno">{i + 1}</td>
              <td>{inv.number}</td>
              <td>{formatDate(inv.date)}</td>
              <td>{inv.poNo}</td>
            </tr>
          ))}
          <tr class="total">
            <td />
            <td colSpan={3}>
              Total ({doc.invoices.length} invoice{doc.invoices.length === 1 ? '' : 's'})
            </td>
          </tr>
        </tbody>
      </table>
      {doc.onePage && (
        <>
          <div class="docket-label">Items</div>
          <DocketItems doc={doc} />
        </>
      )}
      <table class="docket-facts">
        <tbody>
          <tr>
            <td>Packages</td>
            <td>{doc.packages}</td>
          </tr>
          <tr>
            <td>Transporter</td>
            <td>{doc.transporter}</td>
          </tr>
          <tr>
            <td>LR No.</td>
            <td>{doc.lrNo}</td>
          </tr>
        </tbody>
      </table>
      <div class="inv-sign">
        <div>
          <div class="for-company">For {company.name}</div>
          <div class="sign-line">Authorised Signatory</div>
        </div>
      </div>
    </>
  );
}

/** Dispatch docket, page two: every item on those invoices, like items added together. */
function DocketPageTwo({ doc, company }: { doc: DocketDoc; company: PrintCompany }) {
  return (
    <>
      <DocketHead doc={doc} company={company} part="Item list" />
      <DocketItems doc={doc} />
    </>
  );
}

/** The docket's items with their total quantity. */
function DocketItems({ doc }: { doc: DocketDoc }) {
  return (
    <table class="items">
      <thead>
        <tr>
          <th class="center sno">S.No.</th>
          <th>Item</th>
          <th class="center">HSN</th>
          <th class="num">Qty</th>
        </tr>
      </thead>
      <tbody>
        {doc.items.map((it, i) => (
          <tr key={i}>
            <td class="center sno">{i + 1}</td>
            <td style={{ whiteSpace: 'pre-line' }}>{it.desc}</td>
            <td class="center">{it.hsn}</td>
            <td class="num">{it.qty}</td>
          </tr>
        ))}
        <tr class="total">
          <td />
          <td colSpan={2}>
            Total ({doc.items.length} item{doc.items.length === 1 ? '' : 's'})
          </td>
          <td class="num">{doc.totalQty}</td>
        </tr>
      </tbody>
    </table>
  );
}

function ReportTable({ columns, rows, compact }: { columns: ReportDoc['columns']; rows: ReportDoc['rows']; compact?: boolean }) {
  return (
    <table class={compact ? 'items compact' : 'items'}>
      <thead>
        <tr>
          {columns.map((c, i) => (
            <th key={i} class={c.align === 'right' ? 'num' : undefined}>
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((cell, j) => (
              <td key={j} class={columns[j]?.align === 'right' ? 'num' : undefined}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ReportBody({ doc, company }: { doc: ReportDoc; company: PrintCompany }) {
  const st = doc.statement;
  const hasBank = company.bankName || company.bankAccountNo || company.bankIfsc;
  return (
    <>
      {/* a report's heading, centred: the company, then the document and its period (a voucher keeps the invoice's own heading) */}
      <div class="rpt-head" data-testid="print-report-head">
        <div class="rpt-company">{company.name}</div>
        {(company.address || company.gstin) && <div class="rpt-company-line">{[company.address, company.gstin ? `GSTIN: ${company.gstin}` : ''].filter(Boolean).join(' · ')}</div>}
        <div class="name">{st ? st.docTitle : doc.title}</div>
        <div>{st ? st.details.map(([k, v]) => `${k} ${v}`).join(' · ') : doc.period}</div>
        {!st && doc.filters.map((f, i) => <div key={i}>{f}</div>)}
      </div>
      {st && (
        <>
          <div class="inv-parties">
            <div>
              <div class="label">{st.party.label}</div>
              <div class="pname">{st.party.name}</div>
              {st.party.lines.map((l, i) => (
                <div key={i}>{l}</div>
              ))}
            </div>
            <div>
              <div class="label">Summary</div>
              <table class="stmt-summary">
                <tbody>
                  {st.summary.map(([k, v]) => (
                    <tr key={k}>
                      <td>{k}</td>
                      <td class="num">{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {doc.filters.map((f, i) => (
            <div key={i} class="rpt-filter">
              {f}
            </div>
          ))}
        </>
      )}
      <ReportTable columns={doc.columns} rows={doc.rows} compact={!!st} />
      {!st && <p class="inv-narration">{doc.rowCount}</p>}
      {doc.tables?.map((t, i) => (
        <div key={i} class="rpt-more">
          <div class="rpt-more-title">{t.title}</div>
          <ReportTable columns={t.columns} rows={t.rows} compact={!!st} />
        </div>
      ))}
      {st && (
        <>
          {hasBank && (
            <div class="inv-foot">
              <div class="bank">
                <div class="label">Bank details</div>
                {company.bankName && <div>{company.bankName}</div>}
                {company.bankAccountNo && <div>A/c No. {company.bankAccountNo}</div>}
                {company.bankIfsc && <div>IFSC {company.bankIfsc}</div>}
                {company.bankBranch && <div>{company.bankBranch}</div>}
              </div>
            </div>
          )}
          <div class="inv-sign">
            <div>
              <div class="for-company">For {company.name}</div>
              <div class="sign-line">Authorised Signatory</div>
            </div>
          </div>
        </>
      )}
    </>
  );
}


/**
 * A company's own layout, already filled and cleaned (see `printTemplate.ts`), in a shadow root: its styles are its own and cannot reach
 * the app, and the app's cannot reach it. It sits inside the same framed `.print-copy` as the built-in layout.
 */
export function OwnLayout({ html }: { html: string }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
    root.innerHTML = html;
  }, [html]);
  return <div ref={host} class="own-layout" data-testid="own-layout" />;
}

/**
 * One hidden root, shown only while printing (`print.css`): one `.print-copy` per label for a voucher (Original,
 * Duplicate, …), or a single unlabelled one for a report. Mounting this and calling `window.print()` is the whole
 * mechanism — see `PrintCoordinator`. Several documents (vouchers chosen on a list) print one after another, each in all its copies.
 */
export function PrintView({ docs, company, copies, layouts }: { docs: readonly PrintDoc[]; company: PrintCompany; copies: readonly string[]; layouts?: PrintLayouts | undefined }) {
  /** The company's own layout for an invoice or voucher, filled and cleaned — undefined for the built-in one (none set, or it cannot be read). */
  const own = (doc: PrintDoc, label: string): string | undefined => {
    if (doc.kind !== 'invoice' && doc.kind !== 'ledger') return undefined;
    const template = layoutFor(layouts, doc);
    const r = template ? renderLayout(template, doc, company, label, layouts?.images ?? {}) : undefined;
    return r?.ok ? r.html : undefined;
  };
  return (
    <div class="print-root" id="print-root">
      {docs.flatMap((doc, d) =>
        doc.kind === 'docket'
          ? [
              <div key={`${d}-docket-1`} class="paper print-copy bordered">
                <DocketPageOne doc={doc} company={company} />
              </div>,
              ...(doc.onePage
                ? []
                : [
                    <div key={`${d}-docket-2`} class="paper print-copy bordered">
                      <DocketPageTwo doc={doc} company={company} />
                    </div>,
                  ]),
            ]
          : copies.map((label, i) => {
              const html = own(doc, label);
              return (
                <div key={`${d}-${label}-${i}`} class={doc.kind === 'report' && !doc.statement || doc.kind === 'quality' ? 'paper print-copy' : 'paper print-copy bordered'}>
                  {html !== undefined ? (
                    <>
                      <OwnLayout html={html} />
                      {doc.kind === 'invoice' && doc.paymentStatus && <PaymentStatusBox status={doc.paymentStatus} />}
                    </>
                  ) : (
                    <>
                      {doc.kind === 'ledger' && <LedgerBody doc={doc} company={company} copyLabel={label} />}
                      {doc.kind === 'invoice' && <InvoiceBody doc={doc} company={company} copyLabel={label} />}
                      {doc.kind === 'stock' && <StockBody doc={doc} company={company} copyLabel={label} />}
                      {doc.kind === 'report' && <ReportBody doc={doc} company={company} />}
                      {doc.kind === 'quality' && <QualityReportBody doc={doc} company={company} />}
                    </>
                  )}
                </div>
              );
            }),
      )}
    </div>
  );
}
