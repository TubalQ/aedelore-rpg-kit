import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // `_x` marks a deliberately unused binding, e.g. a DM-private field
      // stripped with `const { notes: _notes, ...rest } = entry`.
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // The MCP server's build output is generated.
    "mcp/dist/**",
    // The operator commands' bundles (npm run build:ops), made from linted sources.
    "scripts/*.bundle.mjs",
  ]),
]);

export default eslintConfig;
