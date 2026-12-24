/** @type {import('tailwindcss').Config} */
export default {
    content: [
        "./index.html",
        "./src/**/*.{js,ts,jsx,tsx}",
    ],
    theme: {
        extend: {
            fontFamily: {
                // Brand fonts cover Latin. Other scripts fall back to Noto (built into Android) or Apple's
                // system fonts, never to a random face: Cyrillic/Greek, Arabic, Hebrew, Devanagari, Korean, Japanese, Chinese.
                sans: ['"Outfit Variable"', 'Outfit', '"Noto Sans"', '"Noto Sans Arabic"', '"Geeza Pro"', '"Noto Sans Hebrew"', '"Noto Sans Devanagari"', '"Noto Sans KR"', '"Apple SD Gothic Neo"', '"Noto Sans JP"', '"Hiragino Sans"', '"Noto Sans SC"', '"PingFang SC"', 'system-ui', 'sans-serif'],
                serif: ['"Instrument Serif"', '"Noto Serif"', '"Noto Naskh Arabic"', '"Noto Serif Hebrew"', '"Noto Serif KR"', '"Noto Serif JP"', '"Hiragino Mincho ProN"', '"Noto Serif SC"', '"Songti SC"', 'Georgia', 'serif'],
            },
            transitionTimingFunction: {
                out: 'var(--ease-out)',
                'in-out-strong': 'var(--ease-in-out)',
                sheet: 'var(--ease-sheet)',
            },
            colors: {
                tongue: "hsl(var(--tongue))",
                under: "hsl(var(--under))",
                border: "hsl(var(--border))",
                input: "hsl(var(--input))",
                ring: "hsl(var(--ring))",
                background: "hsl(var(--background))",
                foreground: "hsl(var(--foreground))",
                primary: {
                    DEFAULT: "hsl(var(--primary))",
                    foreground: "hsl(var(--primary-foreground))",
                },
                secondary: {
                    DEFAULT: "hsl(var(--secondary))",
                    foreground: "hsl(var(--secondary-foreground))",
                },
                destructive: {
                    DEFAULT: "hsl(var(--destructive))",
                    foreground: "hsl(var(--destructive-foreground))",
                },
                muted: {
                    DEFAULT: "hsl(var(--muted))",
                    foreground: "hsl(var(--muted-foreground))",
                },
                accent: {
                    DEFAULT: "hsl(var(--accent))",
                    foreground: "hsl(var(--accent-foreground))",
                },
                popover: {
                    DEFAULT: "hsl(var(--popover))",
                    foreground: "hsl(var(--popover-foreground))",
                },
                card: {
                    DEFAULT: "hsl(var(--card))",
                    foreground: "hsl(var(--card-foreground))",
                },
            },
            borderRadius: {
                lg: "var(--radius)",
                md: "calc(var(--radius) - 2px)",
                sm: "calc(var(--radius) - 4px)",
            },
            animation: {
                "accordion-down": "accordion-down 0.2s ease-out",
                "accordion-up": "accordion-up 0.2s ease-out",
                // The waiting line: a short fade and rise (reduced motion: index.css cuts it to nothing).
                "line-in": "line-in 0.2s cubic-bezier(0.23, 1, 0.32, 1)",
            },
            keyframes: {
                "line-in": {
                    from: { opacity: "0", transform: "translateY(6px)" },
                    to: { opacity: "1", transform: "translateY(0)" },
                },
                "accordion-down": {
                    from: { height: "0" },
                    to: { height: "var(--radix-accordion-content-height)" },
                },
                "accordion-up": {
                    from: { height: "var(--radix-accordion-content-height)" },
                    to: { height: "0" },
                },
            },
        },
    },
    plugins: [],
}
