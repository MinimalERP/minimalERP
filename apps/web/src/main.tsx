// Composition root. The only place allowed to import adapters and wire services (see
// tooling/dependency-cruiser.cjs). It builds the command/keyboard services, chooses where the company lives, registers the
// modules, starts the ONE keyboard listener, and renders the shell.
//
// Where the company lives is decided by the build:
//   - built with VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY (the GitHub Pages site): the books are ONLINE. Nothing renders until
//     someone has signed in (invitation only); the company is read from and written to Supabase through the `post-voucher` Edge Function.
//   - built with neither (development and the browser tests): the books live in this browser — a backend that enforces every rule,
//     saved to IndexedDB — and there is no sign-in.
//   Online builds also offer "Use without signing in" on the sign-in page: the same browser-only books, remembered on this device
//   (see auth/mode.ts), with a Sign in button in the top bar to go back. The two never mix: an account's company is online, this one is here.
import { MemoryBackend } from '@minimalerp/adapter-memory';
import { SupabaseAuth, SupabaseBooksBackend, SupabaseCadFiles, SupabaseQualityReports, type SupabaseLike } from '@minimalerp/adapter-supabase';
import type { AuthSession, QualityReportsService } from '@minimalerp/ports';
import { render } from 'preact';
import { AuthScreen, StartupLoading, StartupProblem } from './auth/AuthScreens';
import { type CloudConfig, cloudConfig, landingOf } from './auth/config';
import { chooseLocalBooks, chooseOnlineBooks, prefersLocalBooks } from './auth/mode';
import { LocalQualityReports } from './quality/localReports';
import { BooksHost } from './books/books';
import { createCloudFactory } from './books/cloud';
import { indexedDbStore } from './books/idb';
import { createLocalFactory, memoryStore } from './books/local';
import { SaveTracker } from './books/saving';
import { chosenUi } from './mobile/device';
import { coreModule } from './modules/core';
import { importExportModule } from './modules/importExport';
import { mastersModule } from './modules/masters';
import { reportsModule } from './modules/reports';
import { roadmapModule } from './modules/roadmap';
import { vouchersModule } from './modules/vouchers';
import { ServicesContext } from './shell/hooks';
import { bindBackButton, bindRouter } from './shell/router';
import { Shell } from './shell/Shell';
import { type Account, type CadFilesService, type LocalBooks, createServices } from './shell/services';
import './ui/tokens.css';
import './ui/shell.css';
import './ui/auth.css';
import './ui/print.css';

/** localStorage can throw (blocked, private windows); everything still works without it, just unsaved. */
function safeStorage(): Storage | undefined {
  try {
    const s = window.localStorage;
    s.getItem('minimalerp.probe');
    return s;
  } catch {
    return undefined;
  }
}

function root(): HTMLElement {
  const el = document.getElementById('app');
  if (!el) throw new Error('#app mount point missing from index.html');
  return el;
}

/**
 * "Exit MinimalERP?" — after Back on the Gateway (phones). Stay closes it (that tap also lays a new Back entry). Exit asks the browser to
 * close the app; an installed app is not always allowed to close itself, and then the next Back does it (no entry is left to stop it).
 */
function askToExit(): void {
  document.querySelector('.exit-ask')?.remove();
  const box = document.createElement('div');
  box.className = 'exit-ask';
  box.innerHTML = `<div class="exit-card" role="alertdialog" aria-modal="true" aria-labelledby="exit-title">
    <p id="exit-title"><strong>Exit MinimalERP?</strong></p>
    <p class="exit-note">Press Back again to exit.</p>
    <div class="exit-buttons"><button type="button" class="goto-button" data-exit="stay">Stay</button><button type="button" class="goto-button exit-go" data-exit="go">Exit</button></div>
  </div>`;
  const close = () => box.remove();
  box.addEventListener('click', (e) => {
    const what = (e.target as Element).closest('[data-exit]')?.getAttribute('data-exit');
    if (what === 'go') {
      window.close();
      setTimeout(() => {
        const note = box.querySelector('.exit-note');
        if (note) note.textContent = 'Press Back once more to exit.';
      }, 300);
    } else if (what === 'stay' || e.target === box) close();
  });
  document.body.append(box);
  (box.querySelector('[data-exit="stay"]') as HTMLElement | null)?.focus();
}

/** Shows the application for an open (or not yet created) company. Called once. */
function mountApp(books: BooksHost, saving: SaveTracker, account?: Account, localBooks?: LocalBooks, cadFiles?: CadFilesService, qualityReports?: QualityReportsService): void {
  // A phone (or a device that asked for it) gets the mobile interface instead: its own root over the same books, loaded only then.
  // Nothing of the desktop app below is started for it — and nothing below changes for everyone else.
  if (chosenUi(window, safeStorage()) === 'mobile') {
    void import('./mobile/mount').then(({ mountMobile }) => mountMobile({ books, root: root(), account, localBooks, cadFiles }));
    return;
  }
  const services = createServices({
    target: window,
    storage: safeStorage(),
    books,
    saving,
    account,
    localBooks,
    cadFiles,
    qualityReports,
    modules: [coreModule, roadmapModule, mastersModule, vouchersModule, reportsModule, importExportModule],
  });

  services.keyboard.start();
  bindRouter(services.screens, window);
  // Back is Esc inside the app (sent to whatever has the focus, as the key would be); only the Gateway lets it leave — on a phone only
  // after "Exit MinimalERP?", so a stray Back does not close the books
  bindBackButton(services.screens, window, {
    isModal: () => services.scopes.snapshot().modal,
    onScopes: (l) => services.scopes.subscribe(l),
    pressEsc: () => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })),
    activeNow: () => (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive ?? true,
    ...(window.matchMedia('(pointer: coarse)').matches ? { onGatewayBack: askToExit } : {}),
  });

  render(
    <ServicesContext.Provider value={services}>
      <Shell />
    </ServicesContext.Provider>,
    root(),
  );
}

/** The books live in this browser. `localBooks` is given when the site also has online books to sign in to. */
async function startLocal(localBooks?: LocalBooks): Promise<void> {
  const saving = new SaveTracker();
  const books = new BooksHost(
    createLocalFactory({
      makeBackend: (masters) => new MemoryBackend(masters),
      store: indexedDbStore() ?? memoryStore(),
      saving,
    }),
  );
  render(<StartupLoading />, root());
  await books.restore();
  mountApp(books, saving, undefined, localBooks, undefined, new LocalQualityReports());
}

/** The address carries the invitation's tokens until the auth library has read them; after that they are only clutter (and the router reads the hash). */
/** Which of the account's companies was open last on this device (a convenience: without it, the first company opens). */
function rememberedCompany(storage: Storage | undefined, userId: string) {
  const key = `minimalerp-company-${userId}`;
  return {
    get: () => {
      try {
        return storage?.getItem(key) ?? undefined;
      } catch {
        return undefined;
      }
    },
    set: (companyId: string) => {
      try {
        storage?.setItem(key, companyId);
      } catch {
        // private window or blocked storage: the first company opens next time
      }
    },
  };
}

function clearAuthHash(): void {
  if (/access_token|error/.test(window.location.hash)) window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

/** The books live online, behind a sign-in. */
async function startCloud(config: CloudConfig): Promise<void> {
  const storage = safeStorage();
  const landing = landingOf(window.location.hash); // read BEFORE the auth library consumes and clears the address
  // Someone who chose to keep their books in this browser goes straight to them (an invitation or reset link still wins: it is a way in).
  if (prefersLocalBooks(storage) && landing.kind === 'none') {
    clearAuthHash();
    return startLocal({
      signIn: () => {
        chooseOnlineBooks(storage);
        window.location.reload();
      },
    });
  }
  const { createClient } = await import('@supabase/supabase-js'); // not loaded at all when the books are local
  const client = createClient(config.url, config.anonKey);
  const auth = new SupabaseAuth(client, { redirectTo: new URL(import.meta.env.BASE_URL, window.location.origin).href });

  /** Signed in: open this account's books (or offer to create them), then show the app. */
  const enter = async (session: AuthSession): Promise<void> => {
    clearAuthHash();
    chooseOnlineBooks(storage); // signed in: the online books are the ones in use
    const saving = new SaveTracker();
    const factory = createCloudFactory({
      backend: new SupabaseBooksBackend(client as unknown as SupabaseLike, { region: config.region }),
      drafts: indexedDbStore(`minimalerp-drafts-${session.userId}`) ?? memoryStore(), // scratch work, per person, on this device
      saving,
      lastOpened: rememberedCompany(storage, session.userId),
    });
    const host = new BooksHost(factory);
    render(<StartupLoading />, root());
    try {
      host.adopt(await factory.restore());
    } catch (error) {
      console.error('Could not open the books', error);
      render(<StartupProblem title="Could not open your books" message="The server could not be reached. Check your connection and try again." onRetry={() => void enter(session)} />, root());
      return;
    }
    // Signed out elsewhere (another tab), or the session could not be renewed: back to the sign-in page rather than a dead app.
    auth.onChange((now) => {
      if (!now) window.location.reload();
    });
    // MinimalCAD is the sibling site on this origin (…/minimalCAD/ beside …/minimalERP/), signed in by the same session; VITE_CAD_URL names another address
    const cadSite = (import.meta.env['VITE_CAD_URL'] as string | undefined) ?? new URL('../minimalCAD/', new URL(import.meta.env.BASE_URL, window.location.origin)).href;
    const cad = new SupabaseCadFiles(client as unknown as SupabaseLike);
    const qualityReports = new SupabaseQualityReports(client as unknown as SupabaseLike);
    const cadFiles: CadFilesService = {
      list: (companyId, itemId) => cad.list(companyId, itemId),
      document: (id) => cad.document(id),
      add: (companyId, itemId, name, document) => cad.add(companyId, itemId, name, document),
      remove: (companyId, id) => cad.remove(companyId, id),
      openUrl: (fileId) => `${cadSite}#/item-file/${fileId}`,
      viewerUrl: `${cadSite}view.html`,
    };
    mountApp(
      host,
      saving,
      {
        email: session.email,
        signOut: async () => {
          await auth.signOut();
          window.location.reload();
        },
      },
      undefined,
      cadFiles,
      qualityReports,
    );
  };

  const showSignIn = (signedInByLink: boolean): void => {
    clearAuthHash();
    const useLocal = () => {
      chooseLocalBooks(storage);
      window.location.reload();
    };
    render(<AuthScreen auth={auth} landing={landing} signedInByLink={signedInByLink} onSignedIn={(s) => void enter(s)} onUseLocal={useLocal} />, root());
  };

  render(<StartupLoading label="Starting…" />, root());
  const session = await auth.session(); // waits for the library to read an invitation link, if that is how the person came
  if (session && (landing.kind === 'invite' || landing.kind === 'recovery')) showSignIn(true); // signed in by the link; still needs a password
  else if (session) await enter(session);
  else showSignIn(false);
}

async function start(): Promise<void> {
  try {
    const config = cloudConfig(import.meta.env);
    await (config ? startCloud(config) : startLocal());
  } catch (error) {
    console.error(error);
    render(<StartupProblem title="MinimalERP could not start" message={error instanceof Error ? error.message : 'Something went wrong while starting.'} />, root());
  }
}

void start();

// Installable as an app and a document share target — the built site only, so development and browser tests see no service worker.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((error: unknown) => console.warn('No service worker:', error));
}
