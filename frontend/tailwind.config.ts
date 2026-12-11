import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: "#2563EB",
          light: "#3B82F6",
          dark: "#1D4ED8",
          faint: "#EFF6FF",
        },
        accent: "#F97316",
        surface: "#F8FAFC",
        ink: "#1E293B",
        muted: "#64748B",
        line: "#E2E8F0",
        success: "#16A34A",
        danger: "#DC2626",
        warning: "#D97706",
        sidebar: "#0F172A",
      },
      fontFamily: {
        sans: [
          "Inter",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "PingFang SC",
          "Microsoft YaHei",
          "sans-serif",
        ],
        mono: [
          "JetBrains Mono",
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Consolas",
          "monospace",
        ],
      },
      boxShadow: {
        card: "0 1px 3px rgb(15 23 42 / 0.06), 0 1px 2px rgb(15 23 42 / 0.04)",
        lift: "0 8px 24px rgb(15 23 42 / 0.10)",
      },
    },
  },
  plugins: [],
};

export default config;
