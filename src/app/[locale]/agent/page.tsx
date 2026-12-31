import { notFound } from "next/navigation";
import { InkShell } from "@/components/ink";
import { PageHeader } from "@/components/page-header";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { AGENT_ROUTE } from "@/lib/public-urls";
import { pageMetadata } from "@/lib/seo";
import { AgentBoot } from "./agent-boot";
import "./assistant.css";

export const dynamic = "force-static";

type Params = Promise<{ locale: string }>;

const pageLocale = async (params: Params): Promise<Locale> => {
  const { locale } = await params;
  return isLocale(locale) ? locale : DEFAULT_LOCALE;
};

export async function generateMetadata({ params }: { params: Params }) {
  const locale = await pageLocale(params);
  return pageMetadata({
    title: "Agentic Desk",
    description: "Ask about listed same-stock pools in your browser, with your own model and key. Estimates are not predictions. Fees not guaranteed.",
    path: AGENT_ROUTE,
    locale,
  });
}

export default async function AgentPage({ params }: { params: Params }) {
  const locale = await pageLocale(params);
  if (locale !== DEFAULT_LOCALE) notFound();

  return (
    <InkShell>
      <link rel="agent-manifest" href="/agent/agent-manifest.json" />
      <SiteHeader />
      <main id="main">
        <PageHeader
          title="Agentic Desk"
          subline="Ask about listed same-stock pools. The assistant runs in your browser with the model and key you choose. Estimates are not predictions. Fees not guaranteed."
        />
        <section id="assistant" className="assistant" aria-labelledby="assistant-heading">
          <h2 id="assistant-heading" className="text-lg font-semibold text-cream">Ask SoFinance</h2>
          <p className="mt-2 text-sm leading-7 text-cream/85">
            We read live pool data and can show a pool page link. We do not sign, open a wallet, or build a transaction.
          </p>
          <p className="assistant-note mt-2 text-sm leading-7 text-cream/70">
            Your messages and the pool data the assistant reads go to the LLM provider you choose in AI model settings. The key stays in this browser. SoFinance does not receive it and does not pay for the model.
          </p>
          <p id="assistant-status" role="status" className="mt-3 text-sm text-cream/80">
            Connecting the assistant… If this message stays, the assistant could not load. You can still open the pools page.
          </p>
          <div id="agent-app">
            <div data-ns-slot="header"></div>
            <div className="assistant-panels">
              <div data-ns-slot="chat"></div>
              <div data-ns-slot="agents"></div>
            </div>
            <div data-ns-slot="settings"></div>
          </div>
          <div id="desk-result" hidden></div>
        </section>
      </main>
      <SiteFooter />
      <AgentBoot />
    </InkShell>
  );
}
