import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals, ...nextTs,
  // These three are for the React Compiler, which this site doesn't use. Pages here are drawn on the server, where reading the clock is fine.
  { rules: { "react-hooks/purity": "off", "react-hooks/set-state-in-effect": "off", "react-hooks/preserve-manual-memoization": "off" } },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);
