import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Variáveis que começam com "_" (ou irmãs de um ...resto) são descartadas de propósito.
    rules: { "@typescript-eslint/no-unused-vars": ["warn", { varsIgnorePattern: "^_", argsIgnorePattern: "^_", ignoreRestSiblings: true }] },
  },
  {
    // Scripts de avaliação rodam direto no Node, em CommonJS.
    files: ["eval/**/*.js"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  {
    // O servidor não usa React: funções com nome "use..." ali não são hooks.
    files: ["src/server/**"],
    rules: { "react-hooks/rules-of-hooks": "off" },
  },
  // public/_expo: o app web exportado (gerado, fora do git).
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "src/generated/**", "mobile/**", "public/_expo/**"]),
]);
