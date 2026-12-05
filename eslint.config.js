import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "public/**",
      "Emulator/**",
      "b/**",
      "build/**",
      "node_modules/**",
      "shell.html",
      "run.html",
      "mainsdl.cpp",
      "mainsdl.h",
      "scripts/**",
      "src/types/legacy-globals.d.ts",
      "src/types/dom-loosen.d.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/main.ts", "src/vite-env.d.ts", "vite.config.ts"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        ...globals.browser,
        ...globals.worker,
        ...globals.node,
        ...globals.es2022,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },
  {
    // Classic host scripts: keep lint signal without rewriting classic host idioms.
    files: ["src/app/**/*.ts"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "script",
      globals: {
        ...globals.browser,
        ...globals.worker,
        ...globals.es2022,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": "off",
      "@typescript-eslint/no-unused-expressions": "off",
      "@typescript-eslint/no-this-alias": "off",
      "@typescript-eslint/ban-ts-comment": "off",
      "@typescript-eslint/no-unsafe-function-type": "off",
      "no-undef": "off",
      "no-redeclare": "off",
      "no-var": "off",
      "prefer-const": "off",
      "prefer-rest-params": "off",
      "no-empty": "off",
      "no-useless-escape": "off",
      "no-useless-catch": "off",
      "no-constant-condition": "off",
      "no-fallthrough": "off",
      "no-prototype-builtins": "off",
      "no-cond-assign": "off",
      "no-func-assign": "off",
      "no-async-promise-executor": "off",
      "no-unused-expressions": "off",
      "no-unused-vars": "off",
    },
  },
);
