/**
 * Prices that may leave the building, and the 30-day ECB won rate.
 * A number the editor can see is not, by itself, a number for the PDF.
 */

export type ViewerPrice = {
  /** Viewer is outside the price audience. Stored amounts must be ignored. */
  gated: boolean;
  pricingMode: string | null;
  isPricePublic: boolean | null;
  amount: number | null;
  currency: string | null;
};

export type ShareablePrice =
  | { kind: "blank" }
  | { kind: "usd"; usd: number }
  | { kind: "krw"; krw: number }
  | { kind: "unsupported" };

export function shareablePrice(price: ViewerPrice): ShareablePrice {
  if (price.gated) return { kind: "blank" };
  if (price.isPricePublic !== true) return { kind: "blank" };
  if (price.pricingMode !== "fixed") return { kind: "blank" };
  if (price.amount == null || !Number.isFinite(price.amount) || price.amount < 0) {
    return { kind: "blank" };
  }
  const currency = (price.currency ?? "").trim().toUpperCase();
  if (currency === "USD") return { kind: "usd", usd: price.amount };
  if (currency === "KRW") return { kind: "krw", krw: price.amount };
  return { kind: "unsupported" };
}

export function formatUsd(amount: number): string {
  const cents = Math.round(amount * 100 + 1e-8);
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const rem = abs % 100;
  const grouped = whole.toLocaleString("en-US");
  if (rem === 0) return `${sign}${grouped}`;
  return `${sign}${grouped}.${String(rem).padStart(2, "0")}`;
}

export function formatKrw(amount: number): string {
  return Math.round(amount).toLocaleString("en-US");
}

export function formatFxRate(rate: number): string {
  const rounded = Math.round(rate * 100 + 1e-8) / 100;
  const [whole, frac] = rounded.toFixed(2).split(".");
  return `${Number(whole).toLocaleString("en-US")}.${frac}`;
}

export type FxNote = {
  line1: string;
  line2: string;
  rate: number;
  count: number;
  start: string;
  end: string;
};

export function fxNote(input: {
  rate: number;
  count: number;
  start: string;
  end: string;
}): FxNote {
  return {
    rate: input.rate,
    count: input.count,
    start: input.start,
    end: input.end,
    line1: `환율 / FX ${formatFxRate(input.rate)} KRW/USD · ECB · 30일 평균 / 30-day average`,
    line2: `${input.start}–${input.end} · ${input.count}일 / ${input.count} days`,
  };
}

export type PrintedPrice = {
  /** Null leaves the price line blank. It is not a zero. */
  text: string | null;
  fx: FxNote | null;
};

/**
 * `issueUsd` is a price typed for this PDF only. It is used when the
 * ledger has no externally shareable amount and the caller may set one.
 * It never replaces a public price and is ignored without permission.
 */
/** A typed USD price is for this file only, and only when nothing public is already printable. */
export function issuedUsd(
  shareable: ShareablePrice,
  raw: unknown,
  allow: boolean,
): number | null {
  if (!allow) return null;
  if (shareable.kind === "usd" || shareable.kind === "krw") return null;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw > 100_000_000) return null;
  return raw;
}

export function printPrice(input: {
  shareable: ShareablePrice;
  includeKrw: boolean;
  fx: FxNote | null;
  issueUsd: number | null;
  allowIssuePrice: boolean;
}): PrintedPrice {
  const fx = input.fx;
  if (input.shareable.kind === "usd") {
    const usd = formatUsd(input.shareable.usd);
    if (input.includeKrw && fx) {
      const krw = formatKrw(input.shareable.usd * fx.rate);
      return { text: `${usd} (약 / approx. KRW ${krw})`, fx };
    }
    return { text: usd, fx: null };
  }
  if (input.shareable.kind === "krw") {
    if (!fx) return { text: null, fx: null };
    const usd = formatUsd(input.shareable.krw / fx.rate);
    if (input.includeKrw) {
      return {
        text: `≈ ${usd} (등록가 / original KRW ${formatKrw(input.shareable.krw)})`,
        fx,
      };
    }
    return { text: `≈ ${usd}`, fx };
  }
  const issue = input.issueUsd;
  if (
    input.allowIssuePrice &&
    issue != null &&
    Number.isFinite(issue) &&
    issue >= 0
  ) {
    const usd = formatUsd(issue);
    if (input.includeKrw && fx) {
      const krw = formatKrw(issue * fx.rate);
      return { text: `${usd} (약 / approx. KRW ${krw})`, fx };
    }
    return { text: usd, fx: null };
  }
  return { text: null, fx: null };
}

export function issueDay(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

export function addIsoDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** D-30 through D-1, thirty completed calendar days. D itself is excluded. */
export function fxWindow(day: string): { start: string; end: string; days: string[] } {
  const start = addIsoDays(day, -30);
  const end = addIsoDays(day, -1);
  const days: string[] = [];
  for (let i = 0; i < 30; i++) days.push(addIsoDays(start, i));
  return { start, end, days };
}

export type FxObservation = {
  date: string;
  usdPerEur: number;
  krwPerEur: number;
};

export type FxAverage = {
  rate: number;
  count: number;
  sum: number;
  dates: string[];
  start: string;
  end: string;
};

/**
 * Won per dollar is KRW-per-euro ÷ USD-per-euro on each day both exist.
 * Missing days are skipped. No previous-day fill. Duplicate dates keep the first.
 */
export function averageKrwPerUsd(
  rows: readonly FxObservation[],
  windowDays: readonly string[],
): FxAverage | null {
  const allowed = new Set(windowDays);
  const seen = new Set<string>();
  const daily: { date: string; rate: number }[] = [];
  for (const row of rows) {
    if (!allowed.has(row.date) || seen.has(row.date)) continue;
    if (!Number.isFinite(row.usdPerEur) || !Number.isFinite(row.krwPerEur)) continue;
    if (row.usdPerEur <= 0 || row.krwPerEur <= 0) continue;
    seen.add(row.date);
    daily.push({ date: row.date, rate: row.krwPerEur / row.usdPerEur });
  }
  if (daily.length === 0) return null;
  daily.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const sum = daily.reduce((total, row) => total + row.rate, 0);
  return {
    rate: sum / daily.length,
    count: daily.length,
    sum,
    dates: daily.map((row) => row.date),
    start: windowDays[0] ?? daily[0].date,
    end: windowDays[windowDays.length - 1] ?? daily[daily.length - 1].date,
  };
}

export function ecbCsvUrl(currency: "USD" | "KRW", start: string, end: string): string {
  return `https://data-api.ecb.europa.eu/service/data/EXR/D.${currency}.EUR.SP00.A?startPeriod=${start}&endPeriod=${end}&format=csvdata`;
}

export function parseEcbCsv(csv: string): Map<string, number> {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim());
  const out = new Map<string, number>();
  if (lines.length === 0) return out;
  const header = splitCsv(lines[0]);
  const dateIdx = header.indexOf("TIME_PERIOD");
  const valueIdx = header.indexOf("OBS_VALUE");
  if (dateIdx < 0 || valueIdx < 0) return out;
  for (const line of lines.slice(1)) {
    const cells = splitCsv(line);
    const date = cells[dateIdx]?.trim() ?? "";
    const raw = cells[valueIdx]?.trim() ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !raw) continue;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) continue;
    if (!out.has(date)) out.set(date, value);
  }
  return out;
}

function splitCsv(line: string): string[] {
  return line.split(",").map((cell) => cell.trim().replace(/^"|"$/g, ""));
}

export function alignEcb(
  usd: ReadonlyMap<string, number>,
  krw: ReadonlyMap<string, number>,
  windowDays: readonly string[],
): FxObservation[] {
  const rows: FxObservation[] = [];
  for (const date of windowDays) {
    const usdPerEur = usd.get(date);
    const krwPerEur = krw.get(date);
    if (usdPerEur == null || krwPerEur == null) continue;
    rows.push({ date, usdPerEur, krwPerEur });
  }
  return rows;
}

export type FxSnapshot = FxAverage & { fetchedAt: string };

const fxCache = new Map<string, FxSnapshot>();

export function clearFxCache(): void {
  fxCache.clear();
}

export async function loadFxSnapshot(input: {
  now: Date;
  timeZone: string;
  fetchImpl?: typeof fetch;
  cache?: Map<string, FxSnapshot>;
}): Promise<FxSnapshot | null> {
  let zone = input.timeZone;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(input.now);
  } catch {
    zone = "Asia/Seoul";
  }
  const day = issueDay(input.now, zone);
  const window = fxWindow(day);
  const key = `${zone}:${day}`;
  const cache = input.cache ?? fxCache;
  const fetcher = input.fetchImpl ?? fetch;
  try {
    const [usdRes, krwRes] = await Promise.all([
      fetcher(ecbCsvUrl("USD", window.start, window.end)),
      fetcher(ecbCsvUrl("KRW", window.start, window.end)),
    ]);
    if (!usdRes.ok || !krwRes.ok) throw new Error("ecb");
    const [usdCsv, krwCsv] = await Promise.all([usdRes.text(), krwRes.text()]);
    const average = averageKrwPerUsd(
      alignEcb(parseEcbCsv(usdCsv), parseEcbCsv(krwCsv), window.days),
      window.days,
    );
    if (!average || average.count === 0) throw new Error("empty");
    const snapshot: FxSnapshot = { ...average, fetchedAt: input.now.toISOString() };
    cache.set(key, snapshot);
    return snapshot;
  } catch {
    return cache.get(key) ?? null;
  }
}
