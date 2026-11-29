import type { Locale } from "./config";
import type { Messages } from "./messages";

// Typed keys and locales for the next-intl calls inside src/i18n (the only place that imports next-intl).
declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: Messages;
  }
}
