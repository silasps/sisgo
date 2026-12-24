import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        // Paleta baseada no laranja JOCUM #F47920
        brand: {
          50:  '#fff8f1',
          100: '#ffeedd',
          200: '#fdd9b5',
          300: '#fbb97f',
          // 400/500/600 são CSS variables para suportar personalização por base
          400: 'rgb(var(--brand-400) / <alpha-value>)',
          500: 'rgb(var(--brand-500) / <alpha-value>)',
          600: 'rgb(var(--brand-600) / <alpha-value>)',
          700: '#ba480b',
          800: '#963a10',
          900: '#7a3111',
          950: '#1c0d04',
        },
        // Fundo escuro do sidebar (quase preto, levemente quente)
        dark: {
          800: '#1e1612',
          900: '#140e0a',
          950: '#0d0905',
          // Texto secundário SOBRE fundo escuro (menu lateral, topo, login):
          // o cinza claro original, 7,8:1 sobre dark-950.
          muted: '#9ca3af',
        },
        // Contraste (princípio 10, CLAUDE.md): o gray-400 padrão (#9ca3af)
        // dá 2,5:1 sobre branco — abaixo do mínimo de 4,5:1 para texto. Este
        // tom dá 4,8:1 no branco e 4,6:1 no gray-50. Em fundo escuro use
        // text-dark-muted.
        gray: {
          400: '#6b7280',
        },
      },
    },
  },
  plugins: [],
}

export default config
