import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    projects: [
      "apps/starling",
      "packages/starling-client",
      {
        test: {
          name: "node",
          include: ["{libs,packages}/*/src/**/*.test.{ts,tsx}"],
          // Stretching passwords is slow by design.
          testTimeout: 30_000,
        },
      },
    ],
  },
  fmt: {
    printWidth: 80,
    // Installed from other repositories, whose formatting they keep
    ignorePatterns: [".agents/**"],
  },
  lint: {
    plugins: ["typescript", "react", "unicorn", "oxc", "vitest"],
    options: { typeAware: true, typeCheck: true, denyWarnings: true },
    rules: {
      // Worth having, but not in Oxlint's default set
      "no-case-declarations": "warn",
      "no-empty": "warn",
      "no-fallthrough": "warn",
      "no-prototype-builtins": "warn",
      "no-redeclare": "warn",
      "no-regex-spaces": "warn",
      "no-useless-assignment": "warn",
      "no-var": "warn",
      "prefer-const": "warn",
      "preserve-caught-error": "warn",
      "react/rules-of-hooks": "warn",
      "typescript/ban-ts-comment": "warn",
      "typescript/no-empty-object-type": "warn",
      "typescript/no-explicit-any": "warn",
      "typescript/no-namespace": "warn",
      "typescript/no-unnecessary-type-assertion": "warn",
      "typescript/no-unsafe-call": "warn",
      "typescript/no-unsafe-function-type": "warn",
      "typescript/no-unsafe-member-access": "warn",
      "typescript/only-throw-error": "warn",
      "typescript/prefer-promise-reject-errors": "warn",
      "typescript/restrict-plus-operands": "warn",
      // An async event handler reports its own errors
      "typescript/no-misused-promises": [
        "warn",
        { checksVoidReturn: { attributes: false } },
      ],
      // Leaving a field out of an object is what the rest is for
      "no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
      // The methods here are closures, which don't use `this`
      "typescript/unbound-method": "off",
      // A listener can remove itself while a copy of the list is read
      "unicorn/no-useless-spread": "off",
    },
    overrides: [
      {
        // Starling's core, which shouldn't know what it runs on. Its tests do.
        files: ["apps/starling/src/api/**"],
        excludeFiles: ["**/*.test.ts", "**/test-starling.ts"],
        rules: {
          "no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  group: ["cloudflare:*", "**/cloudflare/**"],
                  message: "Have `src/cloudflare` pass it in instead.",
                },
              ],
            },
          ],
        },
      },
      {
        files: ["**/*.test.ts", "**/*.test.tsx"],
        rules: {
          // Type tests call what doesn't exist, to check that the types refuse it
          "typescript/no-unsafe-call": "off",
          "typescript/no-meaningless-void-operator": "off",
          // Test components report what they see through outer variables
          "react/globals": "off",
          "react/purity": "off",
          "vitest/no-conditional-expect": "off",
          "vitest/require-to-throw-message": "off",
        },
      },
    ],
  },
});
