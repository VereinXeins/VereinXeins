import { existsSync, readdirSync } from "node:fs";

import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

const modules = existsSync("src/modules") ? readdirSync("src/modules") : [];

// Core never imports modules, modules never import each other and neither knows processes, see docs/architektur.md.
const noProcesses = { regex: "/processes/", message: "Kern und Module dürfen keine Prozesse importieren." };
const forbid = (files, regex, message) => ({ files, rules: { "no-restricted-imports": ["error", { patterns: [{ regex, message }, noProcesses] }] } });

export default tseslint.config(
  { ignores: ["dist", "src/api/gen"] },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended, reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: { globals: globals.browser },
  },
  forbid(["src/{api,features,shared}/**"], "/modules/", "Der Kern darf keine Module importieren."),
  ...modules.map((own) => {
    const others = modules.filter((m) => m !== own);
    return forbid([`src/modules/${own}/**`], `\\.\\./(modules/)?(${others.join("|") || "-"})(/|$)`, "Module dürfen einander nicht importieren.");
  }),
);
