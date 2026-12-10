import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const config = [
  ...nextVitals,
  ...nextTs,
  { ignores: [".next/**", "extension/dist/**", "test-results/**", "node_modules/**", "next-env.d.ts", ".dayflow/**"] },
  {
    files: ["tests/**"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  {
    rules: {
      // Intentional full-page navigation after sign-in/out so no cached user data survives.
      "@next/next/no-location-assign-relative-destination": "off",
      // Intentional: data fetching effects that set derived state after load.
      "react-hooks/set-state-in-effect": "off",
    },
  },
];

export default config;
