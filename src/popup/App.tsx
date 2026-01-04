import { FC, useEffect, useMemo, useState, useCallback } from 'react';
import type {
  ParsedResult,
  GetCurrentTabMessage,
  GetCurrentTabResponse,
  InstructionsState,
  GetStorageMessage,
  GetStorageResponse,
  SetStorageMessage,
  SetStorageResponse,
  GetCookiesMessage,
  GetCookiesResponse,
} from '../core/types';
import { parserRegistry } from '../core/parserRegistry';
import { requestChromeApi } from '../utils/chromeApi';
import { HodnoceniResult } from '../parsers/pages/HodnoceniPageParser';

const STORAGE_KEY_PARSED_CACHE = 'bazos_parsed_cache';


type SerializableInstructions = {
  issue: string;
  meta?: { title?: string; message?: string };
};

type CollectedData = {
  phone?: string;
  klic?: string;
};

type CachedParsedData = {
  url: string;
  result: ParsedResult;
  instructions: SerializableInstructions | null;
  collected: CollectedData;
  timestamp: number;
};

const clean = (s: string | null | undefined) => (s ?? '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();

const toCsDate = (iso: string | null | undefined) => {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleDateString('cs-CZ');
  } catch {
    return null;
  }
};

const getPageType = (r: any): string | null => {
  return (r?.raw?.pageType as string) ?? (r?.pageType as string) ?? null;
};

const getAuthBkod = async (url: string): Promise<string | null> => {
  const resp = await requestChromeApi<GetCookiesMessage, GetCookiesResponse>({
    type: 'GET_COOKIES',
    url,
  });
  return resp.ok && typeof resp.cookies?.bkod === 'string' ? resp.cookies.bkod : null;
};

const App: FC = () => {
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingExtended, setIsLoadingExtended] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [result, setResult] = useState<ParsedResult & { reviews: HodnoceniResult["reviews"] | undefined, userAds: HodnoceniResult["userAds"] | undefined } | null>(null);
  const [instructions, setInstructions] = useState<InstructionsState | null>(null);

  const [copied, setCopied] = useState(false);
  const [authBkod, setAuthBkod] = useState<string | null>(null);

  const availableParsers = useMemo(() => parserRegistry.getAvailableParsers().join(', '), []);

  const saveParsedCache = async (
    url: string,
    result: ParsedResult,
    instructions: InstructionsState | null,
    collected: CollectedData
  ) => {
    const serializableInstructions: SerializableInstructions | null = instructions
      ? { issue: instructions.issue, meta: instructions.meta }
      : null;

    const cache: CachedParsedData = {
      url,
      result,
      instructions: serializableInstructions,
      collected,
      timestamp: Date.now(),
    };

    await requestChromeApi<SetStorageMessage, SetStorageResponse>({
      type: 'SET_STORAGE',
      key: STORAGE_KEY_PARSED_CACHE,
      value: JSON.stringify(cache),
    });
  };

  const loadParsedCache = async (currentUrl: string): Promise<CachedParsedData | null> => {
    try {
      const resp = await requestChromeApi<GetStorageMessage, GetStorageResponse>({
        type: 'GET_STORAGE',
        key: STORAGE_KEY_PARSED_CACHE,
      });

      if (resp.ok && typeof resp.value === 'string' && resp.value.trim()) {
        const cache = JSON.parse(resp.value) as CachedParsedData;

        if (cache.url === currentUrl && Date.now() - cache.timestamp < 5 * 60 * 1000) {
          return cache;
        }
      }
      return null;
    } catch {
      return null;
    }
  };

  const createContinueFunction = useCallback((url: string, cachedCollected: CollectedData) => {
    return async (nextData: any): Promise<ParsedResult> => {
      const merged = { ...(cachedCollected ?? {}), ...(nextData ?? {}) };

      const parser = parserRegistry.getParserForUrl(url);
      if (!parser) throw new Error('Parser nebyl nalezen pro tuto adresu.');

      return await parser.parse(url, merged);
    };
  }, []);

  // ---------------------------
  // Initial run
  // ---------------------------
  useEffect(() => {
    (async () => {
      setError(null);
      setCopied(false);
      setIsLoading(true);

      try {
        const tabResp = await requestChromeApi<GetCurrentTabMessage, GetCurrentTabResponse>({
          type: 'GET_CURRENT_TAB',
        });

        

        if (!tabResp.ok || !tabResp.url) throw new Error(tabResp.error || 'Nepodařilo se získat URL aktivní karty.');
        const url = tabResp.url;
        const authBkod = await getAuthBkod(url);
        setAuthBkod(authBkod);

        const cachedData = await loadParsedCache(url);
        if (cachedData) {
          setResult({ ...cachedData.result, reviews: undefined, userAds: undefined });

          if (cachedData.instructions) {
            const restoredInstructions: InstructionsState = {
              issue: cachedData.instructions.issue,
              meta: cachedData.instructions.meta,
              continue: createContinueFunction(url, cachedData.collected),
            };
            setInstructions(restoredInstructions);
          } else {
            setInstructions(null);
          }

          setIsLoading(false);
          return;
        }

        const parser = parserRegistry.getParserForUrl(url);
        if (!parser) throw new Error('Parser nebyl nalezen pro tuto stránku.');

        const parsed = await parser.parse(url)

          setInstructions(null);
          setResult({ ...parsed, reviews: undefined, userAds: undefined });

          await saveParsedCache(url, parsed, null, {});
      } catch (e: any) {
        setError(e?.message || 'Neočekávaná chyba.');
      } finally {
        setIsLoading(false);
      }
    })();
  }, [createContinueFunction, getAuthBkod]);

  // ---------------------------
  // Actions
  // ---------------------------
  const onCopy = async () => {
    try {
      if (!result) return;
      await navigator.clipboard.writeText(JSON.stringify(result, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch (e: any) {
      setError(e?.message || 'Nepodařilo se zkopírovat.');
    }
  };

  const fetchExtendedData = async () => {
    if (!result) return;

    setIsLoadingExtended(true);
    setError(null);

    try {
      const inzeratData = result;

      if (!inzeratData.emailId || !inzeratData.phoneId) {
        throw new Error('Chybí emailId nebo phoneId uživatele.');
      }

      const hodnoceniUrl =
        `https://www.bazos.cz/hodnoceni.php?idmail=${inzeratData.emailId}&idphone=${inzeratData.phoneId}` +
        (inzeratData.name ? `&jmeno=${encodeURIComponent(inzeratData.name)}` : '');

      const parser = parserRegistry.getParserForUrl(hodnoceniUrl);
      if (!parser) throw new Error('Parser nebyl nalezen pro hodnoceni URL.');


      const hodnoceniData = await parser.parse(hodnoceniUrl);

      setResult({ ...inzeratData, reviews: (hodnoceniData as unknown as HodnoceniResult).reviews, userAds: (hodnoceniData as unknown as HodnoceniResult).userAds });
    } catch (e: any) {
      setError(e?.message || 'Nepodařilo se načíst rozšířené informace.');
    } finally {
      setIsLoadingExtended(false);
    }
  };

  // ---------------------------
  // Derived
  // ---------------------------
  const pageType = getPageType(result as any);

  const canLoadExtended = !!result?.emailId && !!result?.phoneId && !instructions && pageType !== 'hodnoceni';


  return (
    <div className="app">
      <header className="header">
        <div className="header__titleRow">
          <div>
            <h1>Bazoš Parser</h1>
            <p className="subtitle">Kontakty · hodnocení · inzeráty</p>
          </div>
        </div>
      </header>

      <div className="content">
        {isLoading && (
          <div className="loader card">
            <div className="spinner" />
            <p>Načítám a zpracovávám stránku…</p>
          </div>
        )}

        {error && (
          <div className="alert alert--danger card">
            <div className="alert__top">
              <div style={{ fontWeight: 900 }}>Chyba</div>
              <button className="iconBtn" onClick={() => setError(null)} type="button" aria-label="Close">
                ✕
              </button>
            </div>
            <div className="alert__body">
              <pre style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{error}</pre>
            </div>
          </div>
        )}

        {!authBkod && (
          <div className="card">
            <div className="card__header">
              <h2>Pro ziskani telefonniho cisla je potreba overit autentizaci</h2>
            </div>
          </div>
        )}

        {/* Main result */}
        {result && !isLoading && (
          <div className="card">
            <div className="card__header">
              <h2>Výsledek</h2>
              <div className="row row--tight">

                <button
                  className="btn btn--ghost btn--small"
                  onClick={onCopy}
                  type="button"
                >
                  {copied ? '✓ Zkopírováno' : 'Kopírovat JSON'}
                </button>
              </div>
            </div>

            <div className="grid2">
              <div className="infoRow">
                <div className="infoRow__label">Jméno</div>
                <div className="infoRow__value">{clean(result.name) || '—'}</div>
              </div>
              <div className="infoRow">
                <div className="infoRow__label">Typ stránky</div>
                <div className="infoRow__value">{pageType || '—'}</div>
              </div>
              <div className="infoRow">
                <div className="infoRow__label">Email ID</div>
                <div className="infoRow__value mono">{clean(result.emailId) || '—'}</div>
              </div>
              <div className="infoRow">
                <div className="infoRow__label">Phone ID</div>
                <div className="infoRow__value mono">{clean(result.phoneId) || '—'}</div>
              </div>
              <div className="infoRow">
                <div className="infoRow__label">Phone Number</div>
                <div className="infoRow__value mono">{clean(result.phoneNumber) || '—'}</div>
              </div>
            </div>

            {!result?.reviews && !result?.userAds && canLoadExtended && (
              <div className="cta">
                <div>
                  <div className="cta__title">Chcete vidět hodnocení a inzeráty?</div>
                  <div className="cta__desc">
                    Jedním klikem načteme hodnocení uživatele, seznam inzerátů a recenze.
                  </div>
                </div>
                <button
                  className="btn btn--ghost"
                  onClick={fetchExtendedData}
                  disabled={isLoadingExtended}
                  type="button"
                >
                  {isLoadingExtended ? 'Načítám…' : '📊 Načíst'}
                </button>
              </div>
            )}

            <details className="details">
              <summary>Zobrazit JSON</summary>
              <pre className="json-output">{JSON.stringify(result, null, 2)}</pre>
            </details>
          </div>
        )}

        {/* Extended data */}
        {result?.reviews && result?.userAds && result?.reviews.length > 0 && result?.userAds.length > 0 && !isLoading && (
          <div className="card card--accent">
            <div className="card__header">
              <h2>Hodnocení uživatele</h2>
              <div className="row row--tight">
                <span className="badge badge--info">rozšířené</span>
                <button className="btn btn--ghost btn--small" onClick={() => setResult({ ...result, reviews: undefined, userAds: undefined })} type="button">
                  ✕ Zavřít
                </button>
              </div>
            </div>

            <div className="tabs">
              {/* Ads */}
              <details className="tab" open>
                <summary className="tab__summary">
                  Inzeráty <span className="badge badge--muted">{Array.isArray(result?.userAds) ? result?.userAds.length : 0}</span>
                </summary>
                <div className="tab__content">
                  {Array.isArray(result?.userAds) && result?.userAds.length > 0 ? (
                    <div className="list">
                      {result?.userAds.map((ad: any, idx: number) => (
                        <AdCard key={`${ad.id}-${idx}`} ad={ad} />
                      ))}
                    </div>
                  ) : (
                    <div className="empty">Žádné inzeráty nebyly nalezeny.</div>
                  )}
                </div>
              </details>

              {/* Reviews */}
              <details className="tab">
                <summary className="tab__summary">
                  Recenze <span className="badge badge--muted">{Array.isArray(result?.reviews) ? result?.reviews.length : 0}</span>
                </summary>
                <div className="tab__content">
                  {Array.isArray(result?.reviews) && result?.reviews.length > 0 ? (
                    <div className="list">
                      {result?.reviews.map((r: any, idx: number) => (
                        <ReviewCard key={`${r.authorEmailId ?? 'x'}-${r.date ?? 'd'}-${idx}`} review={r} />
                      ))}
                    </div>
                  ) : (
                    <div className="empty">Žádné recenze nebyly nalezeny.</div>
                  )}
                </div>
              </details>
            </div>
          </div>
        )}

        <div className="footer">
          <small>Dostupné parsery: {availableParsers}</small>
        </div>
      </div>
    </div>
  );
};

export default App;

// --------------------------------------
// Inline components for extended UI
// --------------------------------------
const AdCard: FC<{ ad: any }> = ({ ad }) => {
  const title = clean(ad.title) || 'Bez názvu';
  const date = toCsDate(ad.addedDate);

  return (
    <div className="itemCard">
      <div className="itemCard__media">
        {ad.imageUrl ? (
          <img src={ad.imageUrl} alt={title} />
        ) : (
          <div className="imgPlaceholder">🖼️</div>
        )}
      </div>

      <div style={{ minWidth: 0 }}>
        <div className="itemCard__top">
          <a className="itemCard__title" href={ad.url} target="_blank" rel="noopener noreferrer" title={title}>
            {title}
          </a>

          <div className="itemCard__actions">
            {ad.url ? (
              <a className="link" href={ad.url} target="_blank" rel="noopener noreferrer">
                otevřít
              </a>
            ) : null}
          </div>
        </div>

        <div className="itemCard__meta">
          {ad.price ? <span className="pill pill--success">{ad.price}</span> : <span className="pill">Cena neuvedena</span>}
          {ad.location ? <span className="badge badge--muted">📍 {ad.location}</span> : <span className="badge badge--muted">📍 —</span>}
          {date ? <span className="badge badge--muted">🗓 {date}</span> : null}
        </div>

        <div className="itemCard__details">
          <span className="mono">ID: {ad.id || '—'}</span>
        </div>
      </div>
    </div>
  );
};

const ReviewCard: FC<{ review: any }> = ({ review }) => {
  const author = clean(review.author) || 'Anonym';
  const date = toCsDate(review.date);
  const isPos = review.rating === 'positive';
  const text = clean(review.text);

  return (
    <div className="reviewCard">
      <div className="reviewCard__top">
        <div className="reviewCard__author">
          <div className="reviewCard__name" title={author}>
            {author}
          </div>

          {review.authorProfileUrl ? (
            <a className="reviewCard__link" href={review.authorProfileUrl} target="_blank" rel="noopener noreferrer">
              profil
            </a>
          ) : null}
        </div>

        <div className="reviewCard__right">
          <span className={`pill ${isPos ? 'pill--success' : 'pill--danger'}`}>{isPos ? 'Kladné' : 'Záporné'}</span>
          {date ? <span className="reviewCard__date">{date}</span> : null}
        </div>
      </div>

      <div className="reviewCard__text">{text || <span className="muted">Bez textu</span>}</div>

      <div className="reviewCard__footer">
        <div className="reviewCard__ids mono">
          {review.authorEmailId ? <span>idmail: {review.authorEmailId}</span> : null}
          {review.authorPhoneId ? <span>idphone: {review.authorPhoneId}</span> : null}
        </div>

        <div className="reviewCard__actions">
          {review.authorProfileUrl ? (
            <a className="link" href={review.authorProfileUrl} target="_blank" rel="noopener noreferrer">
              profil
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );
};
