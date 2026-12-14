import { baseClmmModule } from "@/lib/base-clmm/module";
import { aerodromeSlipstreamDescriptor } from "./descriptor";

export const aerodromeSlipstreamModule = baseClmmModule(aerodromeSlipstreamDescriptor, async () => (await import("./adapter.server")).createAerodromeSlipstreamAdapter());
