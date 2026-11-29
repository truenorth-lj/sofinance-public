/**
 * Options shared by the server translator and the client provider.
 *
 * - `onError` is silent: next-intl logs a missing key with `console.error`, which the Sentry SDK would report. A key
 *   cannot be missing in practice (English is merged under every catalog and catalog.test.ts checks key parity), and a
 *   malformed message fails catalog.test.ts, so nothing here needs a runtime warning [PM minor].
 * - `timeZone` is fixed so server and client render dates identically; amounts are never formatted through next-intl
 *   (see NUMBER_LOCALE in config.ts; catalog.test.ts bans ICU number/date arguments).
 */
export const TRANSLATOR_OPTIONS = {
  onError: () => {},
  timeZone: "UTC",
} as const;
