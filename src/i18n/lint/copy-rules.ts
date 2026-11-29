/**
 * Copy rules shared by every catalog and (from B1) every zh content file. Pure, so tests can run them over any
 * string. Source: sofi-specs/zh-hans-full-site-design.md §9.
 */

/** English: banned everywhere; "Fees not guaranteed" is the one allowed "guaranteed". */
const BANNED_EN = /backtest|\bearn(?:s|ed|ing)?\b|\byields?\b|\bAPY\b|guaranteed|open source|overseas/i;
const ALLOWED_EN = /Fees not guaranteed/gi;

/** Chinese: no earning or return promises, no "free"/"zero fee", no location words. 手续费不保证 is the one allowed 保证. */
// English words as whole words, like BANNED_EN: zh copy links to /learn/* pages, and "learn" is not "earn".
const BANNED_ZH = /赚|收益|被动收入|保本|保证|年化收益|复利收益|零费用|免费|免手续费|海外|境外|\byields?\b|\bearn(?:s|ed|ing)?\b|\bAPY\b|guaranteed|backtest|open source/i;
const ALLOWED_ZH = /手续费不保证/g;

/** Traditional-only characters that have a different Simplified form. Mainland Simplified only (no zh-Hant). */
const TRADITIONAL = /[這個們為與說對會來時從還點開關價費錢幣換號體裡臺灣戶帳續證據數資產際總額變動應該讓給間頁網選擇語簡繁錄鏈幫圖]/;

/** Taiwan usage → mainland usage (glossary.md). */
const TAIWAN_TERMS = /網路|网路|资讯|帐户|程式|支援|透过|品质|连结|影片|成交量/;

/** ICU arguments that would format with the page locale. Pass numbers and dates pre-formatted from src/lib/format. */
const LOCALE_FORMATTED_ARGUMENT = /\{\s*[\w.]+\s*,\s*(?:number|date|time)\b/;

export type CopyViolation = { rule: string; match: string };

function first(pattern: RegExp, text: string) {
  return pattern.exec(text)?.[0];
}

export function englishCopyViolations(text: string): CopyViolation[] {
  const banned = first(BANNED_EN, text.replace(ALLOWED_EN, ""));
  const formatted = first(LOCALE_FORMATTED_ARGUMENT, text);
  return [
    ...(banned ? [{ rule: "banned word", match: banned }] : []),
    ...(formatted ? [{ rule: "locale-formatted ICU argument", match: formatted }] : []),
  ];
}

/** `noDigits`: app and error strings must take every number, symbol and address through a placeholder. */
export function chineseCopyViolations(text: string, { noDigits = false } = {}): CopyViolation[] {
  const checks: [string, RegExp, string][] = [
    ["banned word", BANNED_ZH, text.replace(ALLOWED_ZH, "")],
    ["Traditional character", TRADITIONAL, text],
    ["Taiwan term", TAIWAN_TERMS, text],
    ["locale-formatted ICU argument", LOCALE_FORMATTED_ARGUMENT, text],
    ...(noDigits ? [["digit outside a placeholder", /\d/, text.replace(/\{[^{}]*\}/g, "")] as [string, RegExp, string]] : []),
  ];
  return checks.flatMap(([rule, pattern, subject]) => {
    const match = first(pattern, subject);
    return match ? [{ rule, match }] : [];
  });
}
