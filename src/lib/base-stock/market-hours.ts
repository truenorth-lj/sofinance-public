/**
 * US equity regular session in America/New_York, plus a stale-NAV flag.
 * Early-close days end at 13:00. A regular-session hour whose close rounds to the same cent
 * as the previous hour is treated as a stuck NAV print.
 */

const WEEKDAY: Readonly<Record<string, number>> = {
  Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
};

const OPEN_MINUTE = 9 * 60 + 30;
const CLOSE_MINUTE = 16 * 60;
const EARLY_CLOSE_MINUTE = 13 * 60;

export type SessionFlag = "regular" | "off-hours" | "stale-nav";

export type ClassifiedHour = {
  time: number;
  close: number;
  flag: SessionFlag;
};

type NyParts = { year: number; month: number; day: number; weekday: number; minutes: number };

const holidayCache = new Map<number, Set<string>>();
const earlyCloseCache = new Map<number, Set<string>>();

function parts(epochSeconds: number): NyParts {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(epochSeconds * 1000));
  const map: Record<string, string> = {};
  for (const part of formatted) if (part.type !== "literal") map[part.type] = part.value;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    weekday: WEEKDAY[map.weekday ?? ""] ?? 0,
    minutes: Number(map.hour) * 60 + Number(map.minute),
  };
}

function ymd(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function observed(year: number, month: number, day: number, into: Set<string>) {
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = date.getUTCDay();
  if (weekday === 6) date.setUTCDate(date.getUTCDate() - 1);
  else if (weekday === 0) date.setUTCDate(date.getUTCDate() + 1);
  into.add(ymd(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()));
}

function nthWeekday(year: number, month: number, weekday: number, n: number): { month: number; day: number } {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const shift = (weekday - first.getUTCDay() + 7) % 7;
  return { month, day: 1 + shift + (n - 1) * 7 };
}

function lastWeekday(year: number, month: number, weekday: number): { month: number; day: number } {
  const last = new Date(Date.UTC(year, month, 0));
  const shift = (last.getUTCDay() - weekday + 7) % 7;
  return { month, day: last.getUTCDate() - shift };
}

/** Anonymous Gregorian computus. Returns the month and day of Easter Sunday. */
function easter(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

function addUtcDays(year: number, month: number, day: number, delta: number): { year: number; month: number; day: number } {
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + delta);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

/** 13:00 America/New_York close: Black Friday, July 3 when July 4 is a weekday, and Christmas Eve when Christmas is a weekday. */
function earlyCloses(year: number): Set<string> {
  const cached = earlyCloseCache.get(year);
  if (cached) return cached;
  const days = new Set<string>();
  const thanksgiving = nthWeekday(year, 11, 4, 4);
  const blackFriday = addUtcDays(year, thanksgiving.month, thanksgiving.day, 1);
  if (blackFriday.year === year) days.add(ymd(blackFriday.year, blackFriday.month, blackFriday.day));
  const july4 = new Date(Date.UTC(year, 6, 4));
  if (july4.getUTCDay() >= 1 && july4.getUTCDay() <= 5) {
    const eve = addUtcDays(year, 7, 4, -1);
    if (eve.year === year) days.add(ymd(eve.year, eve.month, eve.day));
  }
  const christmas = new Date(Date.UTC(year, 11, 25));
  if (christmas.getUTCDay() >= 1 && christmas.getUTCDay() <= 5) {
    const eve = addUtcDays(year, 12, 25, -1);
    const eveDate = new Date(Date.UTC(eve.year, eve.month - 1, eve.day));
    if (eve.year === year && eveDate.getUTCDay() >= 1 && eveDate.getUTCDay() <= 5) days.add(ymd(eve.year, eve.month, eve.day));
  }
  earlyCloseCache.set(year, days);
  return days;
}

function holidays(year: number): Set<string> {
  const cached = holidayCache.get(year);
  if (cached) return cached;
  const days = new Set<string>();
  observed(year, 1, 1, days);
  // Jan 1 on a Saturday is observed the Friday before, which belongs to the previous calendar year.
  observed(year + 1, 1, 1, days);
  observed(year, 6, 19, days);
  observed(year, 7, 4, days);
  observed(year, 12, 25, days);
  for (const date of [
    nthWeekday(year, 1, 1, 3),
    nthWeekday(year, 2, 1, 3),
    lastWeekday(year, 5, 1),
    nthWeekday(year, 9, 1, 1),
    nthWeekday(year, 11, 4, 4),
  ]) days.add(ymd(year, date.month, date.day));
  const sunday = easter(year);
  const goodFriday = new Date(Date.UTC(year, sunday.month - 1, sunday.day));
  goodFriday.setUTCDate(goodFriday.getUTCDate() - 2);
  days.add(ymd(goodFriday.getUTCFullYear(), goodFriday.getUTCMonth() + 1, goodFriday.getUTCDate()));
  holidayCache.set(year, days);
  return days;
}

/** True when the hour starts inside the NYSE regular session. */
export function isRegularSessionHour(epochSeconds: number): boolean {
  const clock = parts(epochSeconds);
  if (clock.weekday === 0 || clock.weekday === 6) return false;
  const date = ymd(clock.year, clock.month, clock.day);
  if (holidays(clock.year).has(date)) return false;
  const close = earlyCloses(clock.year).has(date) ? EARLY_CLOSE_MINUTE : CLOSE_MINUTE;
  return clock.minutes >= OPEN_MINUTE && clock.minutes < close;
}

function sameClose(left: number, right: number): boolean {
  return Math.round(left * 100) === Math.round(right * 100);
}

/**
 * Classify each close. Off-hours stay off-hours. A regular-session close that matches
 * the previous hour is a stale NAV print.
 */
export function classifyHours(candles: readonly { time: number; close: number }[]): ClassifiedHour[] {
  const ordered = candles
    .filter((candle) => Number.isFinite(candle.time) && candle.close > 0 && Number.isFinite(candle.close))
    .slice()
    .sort((left, right) => left.time - right.time);
  const out: ClassifiedHour[] = [];
  for (let index = 0; index < ordered.length; index += 1) {
    const candle = ordered[index]!;
    if (!isRegularSessionHour(candle.time)) {
      out.push({ time: candle.time, close: candle.close, flag: "off-hours" });
      continue;
    }
    const previous = index > 0 ? ordered[index - 1] : undefined;
    const stale = previous !== undefined && candle.time - previous.time <= 90 * 60 && sameClose(previous.close, candle.close);
    out.push({ time: candle.time, close: candle.close, flag: stale ? "stale-nav" : "regular" });
  }
  return out;
}
