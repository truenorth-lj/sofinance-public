import { AsyncLocalStorage } from "node:async_hooks";

/** Country from the hosting edge for the MCP request currently running. Unknown outside that request. */
export const mcpRequestCountry = new AsyncLocalStorage<string | null>();
