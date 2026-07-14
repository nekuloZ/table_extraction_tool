/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
    "./node_modules/@tremor/react/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    transparent: "transparent",
    current: "currentColor",
    extend: {
      colors: {
        tremor: {
          brand: {
            faint: "rgb(var(--ed-surface-soft) / <alpha-value>)",
            muted: "rgb(var(--ed-border) / <alpha-value>)",
            subtle: "rgb(var(--ed-accent) / <alpha-value>)",
            DEFAULT: "rgb(var(--ed-primary) / <alpha-value>)",
            emphasis: "rgb(var(--ed-ink) / <alpha-value>)",
            inverted: "rgb(var(--ed-background) / <alpha-value>)",
          },
          background: {
            muted: "rgb(var(--ed-surface-soft) / <alpha-value>)",
            subtle: "rgb(var(--ed-metric-surface) / <alpha-value>)",
            DEFAULT: "rgb(var(--ed-surface) / <alpha-value>)",
            emphasis: "rgb(var(--ed-ink) / <alpha-value>)",
          },
          border: {
            DEFAULT: "rgb(var(--ed-border) / <alpha-value>)",
          },
          ring: {
            DEFAULT: "rgb(var(--ed-focus) / <alpha-value>)",
          },
          content: {
            subtle: "rgb(var(--ed-muted) / <alpha-value>)",
            DEFAULT: "rgb(var(--ed-ink-soft) / <alpha-value>)",
            emphasis: "rgb(var(--ed-ink) / <alpha-value>)",
            strong: "rgb(var(--ed-ink) / <alpha-value>)",
            inverted: "rgb(var(--ed-background) / <alpha-value>)",
          },
        },
        ed: {
          ink: "rgb(var(--ed-ink) / <alpha-value>)",
          "ink-soft": "rgb(var(--ed-ink-soft) / <alpha-value>)",
          muted: "rgb(var(--ed-muted) / <alpha-value>)",
          background: "rgb(var(--ed-background) / <alpha-value>)",
          surface: "rgb(var(--ed-surface) / <alpha-value>)",
          "surface-soft": "rgb(var(--ed-surface-soft) / <alpha-value>)",
          "metric-surface": "rgb(var(--ed-metric-surface) / <alpha-value>)",
          border: "rgb(var(--ed-border) / <alpha-value>)",
          accent: "rgb(var(--ed-accent) / <alpha-value>)",
          primary: "rgb(var(--ed-primary) / <alpha-value>)",
          success: "rgb(var(--ed-success) / <alpha-value>)",
          "success-soft": "rgb(var(--ed-success-soft) / <alpha-value>)",
          warning: "rgb(var(--ed-warning) / <alpha-value>)",
          "warning-soft": "rgb(var(--ed-warning-soft) / <alpha-value>)",
          danger: "rgb(var(--ed-danger) / <alpha-value>)",
          "danger-soft": "rgb(var(--ed-danger-soft) / <alpha-value>)",
          info: "rgb(var(--ed-info) / <alpha-value>)",
          "info-soft": "rgb(var(--ed-info-soft) / <alpha-value>)",
          focus: "rgb(var(--ed-focus) / <alpha-value>)",
        },
      },
      boxShadow: {
        "tremor-input": "0 1px 2px 0 rgb(0 0 0 / 0.05)",
        "tremor-card": "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)",
        "tremor-dropdown": "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
      },
      borderRadius: {
        "tremor-small": "0.375rem",
        "tremor-default": "0.5rem",
        "tremor-full": "9999px",
      },
      fontSize: {
        "tremor-label": ["0.75rem", { lineHeight: "1rem" }],
        "tremor-default": ["0.875rem", { lineHeight: "1.25rem" }],
        "tremor-title": ["1.125rem", { lineHeight: "1.75rem" }],
        "tremor-metric": ["1.875rem", { lineHeight: "2.25rem" }],
      },
    },
  },
  safelist: [
    {
      pattern:
        /^(bg-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|100|200|300|400|500|600|700|800|900|950))$/,
      variants: ["hover", "ui-selected"],
    },
    {
      pattern:
        /^(text-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|100|200|300|400|500|600|700|800|900|950))$/,
      variants: ["hover", "ui-selected"],
    },
    {
      pattern:
        /^(border-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|100|200|300|400|500|600|700|800|900|950))$/,
      variants: ["hover", "ui-selected"],
    },
    {
      pattern:
        /^(ring-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|100|200|300|400|500|600|700|800|900|950))$/,
    },
    {
      pattern:
        /^(stroke-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|100|200|300|400|500|600|700|800|900|950))$/,
    },
    {
      pattern:
        /^(fill-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|100|200|300|400|500|600|700|800|900|950))$/,
    },
  ],
  plugins: [],
};
