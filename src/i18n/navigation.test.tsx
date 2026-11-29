import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const pathname = vi.hoisted(() => ({ current: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));

const { usePublicPathname } = await import("./navigation");

function Probe() {
  return <span>{usePublicPathname()}</span>;
}

describe("usePublicPathname", () => {
  it("reports the public path when the proxy rewrite leaks /en into usePathname()", () => {
    for (const [raw, expected] of [["/en/learn/x", "/learn/x"], ["/en", "/"], ["/learn", "/learn"], ["/app/portfolio", "/app/portfolio"]] as const) {
      pathname.current = raw;
      expect(renderToString(<Probe />)).toBe(`<span>${expected}</span>`);
    }
  });
});
