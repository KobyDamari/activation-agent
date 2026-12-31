import { fileURLToPath } from "node:url";

/** Tests import other packages from source, so they never run a stale build. */
export const alias = [
  {
    find: /^@activation-agent\/([^/]+)$/,
    replacement: fileURLToPath(new URL("./packages/$1/src/index.ts", import.meta.url)),
  },
];
