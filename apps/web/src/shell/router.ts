import type { ScreenStack } from '@minimalerp/command';
import type { MasterKind } from '@minimalerp/domain';
import type { InboxItem } from '@minimalerp/ports';
import { isMasterKindName } from '../books/forms';
import type { PurchasePrefill } from '../vouchers/salesModel';

/**
 * A screen is described by data, never by a component: `{ type, id }`. The router below is the only
 * place that turns that into a URL (and back); ScreenHost is the only place that turns it into UI.
 */
export type ScreenRef =
  | { readonly type: 'menu'; readonly id: string } // 'gateway' or a menu section id
  | { readonly type: 'planned'; readonly id: string } // a command that is on the roadmap but not built yet
  | { readonly type: 'settings-keyboard' }
  | { readonly type: 'settings-gateway-shortcuts' }
  | { readonly type: 'company-new' }
  | { readonly type: 'company-reset' }
  /** Pick which of the account's companies to open (online books). */
  | { readonly type: 'company-switch' }
  /** The open company's one extra person (online books, owner only). */
  | { readonly type: 'company-user' }
  /** The open company's own Gmail script (online books, owner only). */
  | { readonly type: 'company-gmail' }
  /** What this company sent to the owner's other companies via the ERP, and what became of each (ADR-0025). */
  | { readonly type: 'exchange-sent' }
  /** The quote enquiries sent from the company's website. */
  | { readonly type: 'website-enquiries' }
  | { readonly type: 'invoice-settings' }
  /** The company's own print layouts (ADR-0025). */
  | { readonly type: 'print-layouts' }
  | { readonly type: 'import-export' }
  | { readonly type: 'quality-reports'; readonly mode: 'list' | 'create' | 'display' | 'alter'; readonly id?: string }
  /** A master record's form. `seed` pre-fills a new one (Alt+C from a field) and `inline` makes it hand its result back; neither is part of the address. */
  | {
      readonly type: 'master';
      readonly kind: MasterKind;
      readonly mode: MasterMode;
      readonly id?: string;
      readonly seed?: Readonly<Record<string, string>>;
      readonly inline?: boolean;
    }
  | { readonly type: 'master-list'; readonly kind: MasterKind }
  /** A voucher: `create` names a base kind ("payment") or a voucher type id; display/alter name the voucher. `fromOrder` starts a new sales invoice from a sales order's pending lines (not part of the address). */
  | {
      readonly type: 'voucher';
      readonly mode: VoucherMode;
      readonly typeKey?: string;
      readonly id?: string;
      readonly fromQuotation?: string;
      readonly fromOrder?: string;
      /** With `fromOrder`: only these order lines (the ones ticked on the order), not every pending one. Not part of the address. */
      readonly fromOrderLines?: readonly string[];
      /** Selected customer-order lines, prefilled as supplier-order lines. Due dates are already adjusted by the caller. Not part of the address. */
      readonly purchaseOrderLines?: readonly { readonly itemId: string; readonly itemLabel: string; readonly unit: string; readonly qty: string; readonly due: string }[];
      /** A new credit (debit) note for this posted Sales (Purchase) invoice: its lines, named for it. Not part of the address. */
      readonly fromInvoice?: string;
      /** A new voucher made from an AI Inbox proposal (ADR-0023): it posts under the proposal's id. Not part of the address. */
      readonly fromInbox?: InboxItem;
      /** A new Receipt / Payment that settles this posted invoice / bill (F6 / F5 on it), filled in. Not part of the address. */
      readonly fromBill?: string;
      /** A new Purchase invoice for an invoice GSTR-2B has and the books do not: its supplier, number and date. Not part of the address. */
      readonly from2b?: PurchasePrefill;
      /** Opened by its shortcut key: FAST ENTRY — a save starts a fresh voucher of the same type instead of closing the window. Not part of the address. */
      readonly fast?: boolean;
    }
  /** The AI Inbox: proposals made from documents sent from Gmail, waiting to be accepted or rejected. */
  | { readonly type: 'inbox' }
  /** A report. The Ledger report names its ledger; without one it asks for it. */
  | { readonly type: 'report'; readonly report: ReportKind; readonly ledgerId?: string; readonly itemId?: string; readonly kind?: string; readonly groupId?: string };

export type MasterMode = 'create' | 'display' | 'alter';
export type VoucherMode = 'create' | 'display' | 'alter';
export type ReportKind = 'daybook' | 'ledger' | 'stock-summary' | 'stock-item' | 'sales-orders' | 'purchase-orders' | 'sales-register' | 'party-items' | 'vouchers' | 'trial-balance' | 'book' | 'profit-loss' | 'balance-sheet' | 'outstanding' | 'gstr1' | 'gstr3b' | 'gst-purchases' | 'gst-itc';
const MODES: readonly string[] = ['create', 'display', 'alter'];

export const GATEWAY: ScreenRef = { type: 'menu', id: 'gateway' };

export const sameScreen = (a: ScreenRef, b: ScreenRef): boolean => refToHash(a) === refToHash(b);

/** `#/gateway`, `#/menu/masters`, `#/planned/report.trialBalance`, `#/settings/keyboard`, `#/master/ledger/create`, `#/master/party/alter/<id>`, `#/masters/ledger` */
export function refToHash(ref: ScreenRef): string {
  switch (ref.type) {
    case 'menu':
      return ref.id === 'gateway' ? '#/gateway' : `#/menu/${encodeURIComponent(ref.id)}`;
    case 'planned':
      return `#/planned/${encodeURIComponent(ref.id)}`;
    case 'settings-keyboard':
      return '#/settings/keyboard';
    case 'settings-gateway-shortcuts':
      return '#/settings/gateway-shortcuts';
    case 'company-new':
      return '#/company/new';
    case 'company-reset':
      return '#/company/reset';
    case 'company-switch':
      return '#/company/switch';
    case 'company-user':
      return '#/company/user';
    case 'company-gmail':
      return '#/company/gmail';
    case 'exchange-sent':
      return '#/sent';
    case 'website-enquiries':
      return '#/website-enquiries';
    case 'invoice-settings':
      return '#/company/invoice-settings';
    case 'print-layouts':
      return '#/company/print-layouts';
    case 'inbox':
      return '#/inbox';
    case 'import-export':
      return '#/import-export';
    case 'quality-reports':
      if (ref.mode === 'list') return '#/quality-reports';
      if (ref.mode === 'create') return '#/quality-reports/new';
      return `#/quality-reports/${ref.mode}/${encodeURIComponent(ref.id ?? '')}`;
    case 'master':
      return ref.mode === 'create' || ref.id === undefined
        ? `#/master/${ref.kind}/create`
        : `#/master/${ref.kind}/${ref.mode}/${encodeURIComponent(ref.id)}`;
    case 'master-list':
      return `#/masters/${ref.kind}`;
    case 'voucher':
      return ref.mode === 'create' || ref.id === undefined
        ? `#/voucher/new/${encodeURIComponent(ref.typeKey ?? '')}`
        : `#/voucher/${ref.mode}/${encodeURIComponent(ref.id)}`;
    case 'report':
      if (ref.report === 'ledger' && ref.ledgerId) return `#/report/ledger/${encodeURIComponent(ref.ledgerId)}`;
      if (ref.report === 'stock-item' && ref.itemId) return `#/report/stock-item/${encodeURIComponent(ref.itemId)}`;
      if (ref.report === 'trial-balance' && ref.groupId) return `#/report/trial-balance/${encodeURIComponent(ref.groupId)}`;
      if (ref.report === 'book' && ref.kind) return `#/report/book/${encodeURIComponent(ref.kind)}`;
      if (ref.report === 'outstanding' && ref.kind) return `#/report/outstanding/${encodeURIComponent(ref.kind)}${ref.ledgerId ? `/${encodeURIComponent(ref.ledgerId)}` : ''}`;
      if (ref.report === 'vouchers' && ref.kind) return `#/report/vouchers/${encodeURIComponent(ref.kind)}`;
      if ((ref.report === 'gstr1' || ref.report === 'gstr3b' || ref.report === 'gst-purchases' || ref.report === 'gst-itc') && ref.kind) return `#/report/${ref.report}/${encodeURIComponent(ref.kind)}`;
      if (ref.report === 'sales-orders' && ref.itemId) return `#/report/sales-orders/${encodeURIComponent(ref.itemId)}`;
      if (ref.report === 'purchase-orders' && ref.itemId) return `#/report/purchase-orders/${encodeURIComponent(ref.itemId)}`;
      return `#/report/${ref.report}`;
  }
}

/** The screen an address points at, or undefined if it is not one we recognise. */
export function hashToRef(hash: string): ScreenRef | undefined {
  const path = hash.replace(/^#/, '').split('?')[0] ?? '';
  if (path === '' || path === '/' || path === '/gateway') return GATEWAY;
  if (path === '/settings/keyboard') return { type: 'settings-keyboard' };
  if (path === '/settings/gateway-shortcuts') return { type: 'settings-gateway-shortcuts' };
  if (path === '/company/new') return { type: 'company-new' };
  if (path === '/company/reset') return { type: 'company-reset' };
  if (path === '/company/switch') return { type: 'company-switch' };
  if (path === '/company/user') return { type: 'company-user' };
  if (path === '/company/gmail') return { type: 'company-gmail' };
  if (path === '/sent') return { type: 'exchange-sent' };
  if (path === '/website-enquiries') return { type: 'website-enquiries' };
  if (path === '/company/invoice-settings') return { type: 'invoice-settings' };
  if (path === '/company/print-layouts') return { type: 'print-layouts' };
  if (path === '/inbox') return { type: 'inbox' };
  if (path === '/import-export') return { type: 'import-export' };
  if (path === '/quality-reports') return { type: 'quality-reports', mode: 'list' };
  if (path === '/quality-reports/new') return { type: 'quality-reports', mode: 'create' };
  const qualityReport = /^\/quality-reports\/(display|alter)\/(.+)$/.exec(path);
  if (qualityReport) {
    try {
      return { type: 'quality-reports', mode: qualityReport[1] as 'display' | 'alter', id: decodeURIComponent(qualityReport[2] ?? '') };
    } catch {
      return undefined;
    }
  }
  const record = /^\/master\/([A-Za-z]+)\/(create|display|alter)(?:\/(.+))?$/.exec(path);
  if (record) {
    const [, kind = '', mode = '', rawId] = record;
    if (!isMasterKindName(kind) || !MODES.includes(mode)) return undefined;
    if (mode === 'create') return { type: 'master', kind, mode: 'create' };
    if (rawId === undefined) return undefined;
    try {
      return { type: 'master', kind, mode: mode as MasterMode, id: decodeURIComponent(rawId) };
    } catch {
      return undefined;
    }
  }
  const voucher = /^\/voucher\/(new|display|alter)\/(.+)$/.exec(path);
  if (voucher) {
    try {
      const value = decodeURIComponent(voucher[2] ?? '');
      return voucher[1] === 'new' ? { type: 'voucher', mode: 'create', typeKey: value } : { type: 'voucher', mode: voucher[1] as VoucherMode, id: value };
    } catch {
      return undefined;
    }
  }
  const report = /^\/report\/(daybook|ledger|stock-summary|stock-item|sales-orders|purchase-orders|sales-register|party-items|vouchers|trial-balance|book|profit-loss|balance-sheet|outstanding|gstr1|gstr3b|gst-purchases|gst-itc)(?:\/(.+))?$/.exec(path);
  if (report) {
    if (report[1] === 'daybook') return { type: 'report', report: 'daybook' };
    if (report[1] === 'stock-summary') return { type: 'report', report: 'stock-summary' };
    if (report[1] === 'sales-register') return { type: 'report', report: 'sales-register' };
    if (report[1] === 'party-items') return { type: 'report', report: 'party-items' };
    try {
      if (report[1] === 'profit-loss') return { type: 'report', report: 'profit-loss' };
      if (report[1] === 'balance-sheet') return { type: 'report', report: 'balance-sheet' };
      if (report[1] === 'trial-balance') return report[2] ? { type: 'report', report: 'trial-balance', groupId: decodeURIComponent(report[2]) } : { type: 'report', report: 'trial-balance' };
      if (report[1] === 'book') return report[2] === 'cash' || report[2] === 'bank' ? { type: 'report', report: 'book', kind: report[2] } : undefined;
      if (report[1] === 'outstanding') {
        const [side, party] = (report[2] ?? '').split('/');
        if (side !== 'receivable' && side !== 'payable') return undefined;
        return party ? { type: 'report', report: 'outstanding', kind: side, ledgerId: decodeURIComponent(party) } : { type: 'report', report: 'outstanding', kind: side };
      }
      if (report[1] === 'gstr1' || report[1] === 'gstr3b' || report[1] === 'gst-purchases' || report[1] === 'gst-itc') {
        if (report[2] === undefined) return { type: 'report', report: report[1] };
        // a month, a quarter (a quarterly return) or a whole GST year (the ITC follow-up list)
        return /^\d{4}-(0[1-9]|1[0-2]|Q[1-4]|FY)$/.test(report[2]) ? { type: 'report', report: report[1], kind: report[2] } : undefined;
      }
      if (report[1] === 'vouchers') return report[2] ? { type: 'report', report: 'vouchers', kind: decodeURIComponent(report[2]) } : undefined;
      if (report[1] === 'sales-orders') return report[2] ? { type: 'report', report: 'sales-orders', itemId: decodeURIComponent(report[2]) } : { type: 'report', report: 'sales-orders' };
      if (report[1] === 'purchase-orders') return report[2] ? { type: 'report', report: 'purchase-orders', itemId: decodeURIComponent(report[2]) } : { type: 'report', report: 'purchase-orders' };
      if (report[1] === 'stock-item') return report[2] ? { type: 'report', report: 'stock-item', itemId: decodeURIComponent(report[2]) } : { type: 'report', report: 'stock-item' };
      return report[2] ? { type: 'report', report: 'ledger', ledgerId: decodeURIComponent(report[2]) } : { type: 'report', report: 'ledger' };
    } catch {
      return undefined;
    }
  }
  const list = /^\/masters\/([A-Za-z]+)$/.exec(path);
  if (list) return isMasterKindName(list[1] ?? '') ? { type: 'master-list', kind: list[1] as MasterKind } : undefined;
  const m = /^\/(menu|planned)\/(.+)$/.exec(path);
  if (!m) return undefined;
  let id: string;
  try {
    id = decodeURIComponent(m[2] as string);
  } catch {
    return undefined;
  }
  return m[1] === 'menu' ? { type: 'menu', id } : { type: 'planned', id };
}

/** Only what the router needs from `window`, so it can be tested without a browser. */
export interface RouterWindow {
  readonly location: { hash: string };
  readonly history: { readonly state?: unknown; replaceState(data: unknown, unused: string, url?: string | null): void };
  addEventListener(type: 'hashchange', listener: () => void): void;
  removeEventListener(type: 'hashchange', listener: () => void): void;
}

/**
 * Keeps the address bar and the screen stack in step.
 *   - on load, the address decides the screen (Gateway beneath it, so Esc has somewhere to go)
 *   - as the user navigates, the address follows the top screen (no history clutter: Esc is "back")
 *   - if the address is edited by hand, the stack follows it
 */
export function bindRouter(screens: ScreenStack<ScreenRef>, win: RouterWindow): () => void {
  const fromAddress = () => {
    const ref = hashToRef(win.location.hash);
    if (!ref) return;
    if (sameScreen(ref, GATEWAY)) screens.reset(GATEWAY);
    else screens.reset(GATEWAY, ref);
  };
  const toAddress = () => {
    const ref = screens.top.screen;
    const hash = ref.type === 'inbox' ? withShareStatus(refToHash(ref), win.location.hash) : refToHash(ref);
    if (win.location.hash !== hash) win.history.replaceState(win.history.state ?? null, '', hash); // keeps the back button's mark
  };

  if (win.location.hash) fromAddress();
  toAddress();
  const offStack = screens.subscribe(toAddress);
  const onHash = () => {
    if (win.location.hash !== refToHash(screens.top.screen)) fromAddress();
  };
  win.addEventListener('hashchange', onHash);
  return () => {
    offStack();
    win.removeEventListener('hashchange', onHash);
  };
}

/** Keep the service worker's share result long enough for the Inbox to show a received file or an error. */
function withShareStatus(hash: string, currentHash: string): string {
  const query = currentHash.split('?')[1] ?? '';
  const params = new URLSearchParams(query);
  if (!params.has('shared') && !params.has('shareError')) return hash;
  const status = new URLSearchParams();
  if (params.has('shared')) status.set('shared', '1');
  if (params.has('shareError')) status.set('shareError', '1');
  return `${hash}?${status.toString()}`;
}

/** Only what the back button needs from `window`. */
export interface BackWindow {
  readonly location: { hash: string };
  readonly history: {
    readonly state: unknown;
    pushState(data: unknown, unused: string, url?: string | null): void;
    replaceState(data: unknown, unused: string, url?: string | null): void;
    go(delta: number): void;
  };
  addEventListener(type: 'popstate' | 'pointerdown', listener: (e: Event) => void, capture?: boolean): void;
  removeEventListener(type: 'popstate' | 'pointerdown', listener: (e: Event) => void, capture?: boolean): void;
}

export interface BackButtonOptions {
  /** A dialog is open over the screen (Back closes it, as Esc does). */
  readonly isModal: () => boolean;
  readonly onScopes: (listener: () => void) => () => void;
  /** Esc, sent where the focus is. */
  readonly pressEsc: () => void;
  /** Back on the Gateway (phones): ask before leaving. Left out, Back there leaves at once. */
  readonly onGatewayBack?: () => void;
  /** Whether the page has a fresh user activation right now (navigator.userActivation.isActive); tests say yes. */
  readonly activeNow?: () => boolean;
}

/**
 * Every history entry this knows carries `{ erpBack: n }`: how many of our entries lie beneath and including it (the page's own entry is 0).
 * An entry without it was made by an address typed or a link followed — a navigation, never a Back.
 */
const depthOf = (state: unknown): number | undefined => {
  const n = (state as { erpBack?: unknown } | null)?.erpBack;
  return typeof n === 'number' && n >= 0 ? n : undefined;
};

/**
 * The phone's Back button (and the browser's) is Esc inside the application; only on the Gateway, with nothing open over it, does it leave —
 * on a phone after asking. The router never piles up history, so without this Back would close the app from any screen.
 *
 * One history entry is kept per level to go back through (each screen above the Gateway, a dialog, and — with `onGatewayBack` — one for the
 * Gateway itself). Back uses one up and this presses Esc. Chrome IGNORES entries a page adds without a user's tap, and after a Back ignores
 * new ones until the next tap (its "history manipulation intervention" — Back must never trap anyone), so entries are only ever added while
 * the person is tapping (a touch or a click; keys belong to the keyboard layer), never straight after a Back: a Back that steps a field back (and leaves the screen open) is made up for at
 * the next tap. Screens closed by Esc give their entries back at once.
 */
export function bindBackButton(screens: ScreenStack<ScreenRef>, win: BackWindow, o: BackButtonOptions): () => void {
  let dropping = 0; // entries we are taking back ourselves (history.go): those popstates are not the person's
  let tappedSinceBack = true;
  const wanted = () => screens.depth - 1 + (o.isModal() ? 1 : 0) + (o.onGatewayBack ? 1 : 0);
  const keepAddress = () => {
    const hash = refToHash(screens.top.screen);
    if (win.location.hash !== hash) win.history.replaceState(win.history.state ?? null, '', hash);
  };
  let at = 0; // the depth of the entry we are on
  const stamp = () => {
    at = 0;
    win.history.replaceState({ erpBack: 0 }, '', win.location.hash);
  };
  const sync = () => {
    if (dropping > 0) return;
    const have = depthOf(win.history.state) ?? 0;
    const want = wanted();
    if (have > want) {
      dropping = have - want;
      win.history.go(want - have);
    } else if (have < want && tappedSinceBack && (o.activeNow?.() ?? true)) {
      for (let n = have + 1; n <= want; n++) win.history.pushState({ erpBack: n }, '', refToHash(screens.top.screen));
    }
    at = depthOf(win.history.state) ?? 0;
  };
  const onPop = () => {
    if (dropping > 0) {
      dropping = 0; // one popstate for the whole jump
      keepAddress();
      sync();
      return;
    }
    const depth = depthOf(win.history.state);
    if (depth === undefined || depth >= at) {
      // an address typed, a link followed, or Forward: the router follows the address; this only starts counting from here
      if (depth === undefined) stamp();
      else at = depth;
      return;
    }
    at = depth;
    tappedSinceBack = false;
    keepAddress();
    if (screens.depth > 1 || !sameScreen(screens.top.screen, GATEWAY) || o.isModal()) o.pressEsc();
    else o.onGatewayBack?.();
  };
  const onTap = (e: Event) => {
    if (!e.isTrusted) return; // only the person's own touch or click counts
    tappedSinceBack = true;
    queueMicrotask(sync);
  };
  win.addEventListener('popstate', onPop);
  win.addEventListener('pointerdown', onTap, true);
  const offStack = screens.subscribe(sync);
  const offScopes = o.onScopes(sync);
  if (depthOf(win.history.state) === undefined) stamp();
  sync();
  return () => {
    win.removeEventListener('popstate', onPop);
    win.removeEventListener('pointerdown', onTap, true);
    offStack();
    offScopes();
  };
}
