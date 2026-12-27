import type { BackendSpec } from "../contracts.js";
import { EXA_SPEC } from "./exa.js";
import { PARALLEL_SPEC } from "./parallel.js";

const BACKEND_SPECS: Partial<Record<string, BackendSpec>> = { exa: EXA_SPEC, parallel: PARALLEL_SPEC };

export { EXA_SPEC, PARALLEL_SPEC };
export { BACKEND_SPECS };
