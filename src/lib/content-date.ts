import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A YYYY-MM-DD content date (guide `updated`, blog dates) as shown on a page in `locale`. English keeps each page's
 * existing format (`english`); Simplified Chinese is 2026年11月21日, digits as-is (numbers stay en-US).
 */
export function formatContentDate(isoDate: string, locale: Locale = DEFAULT_LOCALE, english: (iso: string) => string = (iso) => iso): string {
  if (locale === DEFAULT_LOCALE) return english(isoDate);
  const match = ISO_DATE.exec(isoDate);
  if (!match) throw new Error(`Invalid content date: ${isoDate}`);
  const [, year, month, day] = match;
  return `${year}年${Number(month)}月${Number(day)}日`;
}
