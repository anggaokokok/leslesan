import type { Config } from 'tailwindcss'

/**
 * Tailwind CSS config — scans app/components/lib sources for class names.
 * Matches the utility-first style already used across the app.
 */
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {},
  },
  plugins: [],
}

export default config
