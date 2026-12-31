"use client";

import { useEffect } from "react";

/** Loads the desk module after the page mounts. The runtime is an ES module in public/. */
export function AgentBoot() {
  useEffect(() => {
    const script = document.createElement("script");
    script.type = "module";
    script.src = "/agent/site.js";
    document.body.append(script);
    return () => {
      script.remove();
    };
  }, []);
  return null;
}
