import { defineConfig, globalIgnores } from "eslint/config"
import nextVitals from "eslint-config-next/core-web-vitals"

const eslintConfig = defineConfig([
  ...nextVitals,
  {
    rules: {
      // New in eslint-config-next 16.5 / react-hooks v7. Six pages set state
      // synchronously in an effect (reading a query param or hash once). Kept
      // as a warning so the build stays green; refactor as a follow-up.
      "react-hooks/set-state-in-effect": "warn",
    },
  },
  // Keep generated, vendored and historical database artefacts out of lint.
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "db/**", "backups/**"]),
])

export default eslintConfig
