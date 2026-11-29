import { createTranslator } from "next-intl";
import type { Locale } from "./config";
import { messagesFor, type Messages, type Namespace } from "./messages";
import { TRANSLATOR_OPTIONS } from "./translator-options";

/**
 * Translator for server components, metadata and route handlers that render copy. Reads the catalog directly (no
 * request config, no `headers()`), so pages stay statically rendered.
 */
export function getT<N extends Namespace>(locale: Locale, namespace: N) {
  return createTranslator<Messages, N>({ locale, messages: messagesFor(locale, [namespace]) as Messages, namespace, ...TRANSLATOR_OPTIONS });
}
