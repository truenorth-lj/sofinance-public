import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider, useT } from "./client";
import { messagesFor } from "./messages";
import { getT } from "./server";

afterEach(() => vi.restoreAllMocks());

function Probe() {
  const t = useT("common");
  return <span>{t("languageSwitch.label")}</span>;
}

describe("translators", () => {
  it("server getT reads the catalog for the locale", () => {
    expect(getT("en", "common")("languageSwitch.label")).toBe("Language");
    expect(getT("zh-hans", "common")("languageSwitch.label")).toBe("语言");
  });

  it("client provider renders the locale's strings", () => {
    expect(renderToString(<I18nProvider locale="zh-hans" messages={messagesFor("zh-hans", ["common"])}><Probe /></I18nProvider>))
      .toBe("<span>语言</span>");
  });

  it("a missing message is silent: no console error, so nothing reaches Sentry", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const html = renderToString(<I18nProvider locale="zh-hans" messages={{}}><Probe /></I18nProvider>);
    expect(html).toContain("languageSwitch.label");
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});
