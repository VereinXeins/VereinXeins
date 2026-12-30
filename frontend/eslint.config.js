import { existsSync, readdirSync } from "node:fs";

import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

const appFunctions = existsSync("src/appfunctions") ? readdirSync("src/appfunctions") : [];

// Core never imports app functions, app functions never import each other and neither knows processes, see docs/architektur.md.
const noProcesses = { regex: "/processes/", message: "Kern und AppFunction dürfen keine Prozesse importieren." };
const forbid = (files, regex, message) => ({ files, rules: { "no-restricted-imports": ["error", { patterns: [{ regex, message }, noProcesses] }] } });

export default tseslint.config(
  { ignores: ["dist", "src/api/gen"] },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended, reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: { globals: globals.browser },
  },
  forbid(["src/{api,features,shared}/**"], "/appfunctions/", "Der Kern darf keine AppFunction importieren."),
  ...appFunctions.map((own) => {
    const others = appFunctions.filter((m) => m !== own);
    return forbid([`src/appfunctions/${own}/**`], `\\.\\./(appfunctions/)?(${others.join("|") || "-"})(/|$)`, "AppFunction dürfen einander nicht importieren.");
  }),
);
