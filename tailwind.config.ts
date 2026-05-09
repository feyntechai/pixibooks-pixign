import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        cream: "hsl(var(--cream))",
        brown: "hsl(var(--brown))",
        blush: "hsl(var(--blush))",
        "body-color": "var(--text-body-color)",
        "on-dark": "var(--text-on-dark)",
        surface: {
          base: "hsl(var(--cream))",
          dark: "hsl(var(--brown))",
          card: "hsl(0 0% 100%)",
        },
        border: "var(--border-color)",
      },
      fontFamily: {
        serif: "var(--font-serif)",
        sans: "var(--font-sans)",
      },
      fontSize: {
        display: "var(--text-display)",
        h1: "var(--text-h1)",
        h2: "var(--text-h2)",
        h3: "var(--text-h3)",
        body: "var(--text-body)",
        sm: "var(--text-sm)",
        label: "var(--text-label)",
      },
      lineHeight: {
        tight: "var(--leading-tight)",
        normal: "var(--leading-normal)",
        loose: "var(--leading-loose)",
      },
      letterSpacing: {
        tight: "var(--tracking-tight)",
        wide: "var(--tracking-wide)",
        widest: "var(--tracking-widest)",
      },
      spacing: {
        1: "var(--sp-1)",
        2: "var(--sp-2)",
        3: "var(--sp-3)",
        4: "var(--sp-4)",
        6: "var(--sp-6)",
        8: "var(--sp-8)",
        12: "var(--sp-12)",
        16: "var(--sp-16)",
        24: "var(--sp-24)",
        section: "var(--section-py)",
      },
      borderRadius: {
        none: "var(--radius-none)",
        sm: "var(--radius-sm)",
        brand: "var(--radius)",
        pill: "var(--radius-pill)",
      },
      boxShadow: {
        book: "var(--shadow-book)",
        card: "var(--shadow-card)",
      },
      transitionTimingFunction: {
        default: "var(--ease-default)",
        enter: "var(--ease-enter)",
      },
      zIndex: {
        navbar: "var(--z-navbar)",
        modal: "var(--z-modal)",
        toast: "var(--z-toast)",
      },
    },
  },
  plugins: [],
};
export default config;
