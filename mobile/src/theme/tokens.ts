import { appearance, type AccentName, type ReadingFont, type ThemeName } from "./appearance";

/**
 * Sistema visual da Mente (app e site), versão 3: preto como base absoluta, cinzas muito
 * escuros (com um sopro de violeta) para dar profundidade, e o roxo só onde ele significa algo:
 * interação, seleção, estado e a identidade da Kally. Nada de fundos iluminados nem grandes
 * superfícies roxas; gradientes só como luz sutil.
 *
 * Contrastes sobre bg (#000): text 19.4:1, muted 8.7:1, faint 5.3:1, violet300 12.0:1,
 * violet400 7.9:1. Desde a aparência 4 (10/12/2026) o fundo, o tom de destaque e a fonte de leitura vêm da escolha
 * da pessoa (appearance.ts); o padrão é exatamente a v3. violet500 só para linhas, brilhos e preenchimentos. Texto branco sobre o
 * roxo primário (pior ponto #5F33D2): 7.0:1.
 */

/** Fundos: Noite é o preto absoluto da v3; Grafite é escuro sem ser preto puro (cansa menos em leituras longas). */
export const NEUTRALS = {
  noite: {
    bg: "#000000",
    surface: "#0B0A0E",
    surfaceRaised: "#131217",
    surfacePressed: "#1C1A22",
    glass: "rgba(14,13,18,0.88)",
    line: "#242129",
    lineStrong: "#34303D",
    lineControl: "#615C70",
    text: "#F2EFFA",
    muted: "#AAA4BF",
    faint: "#867FA1",
    surfaceGradient: ["#0F0E13", "#0A090D"],
    surfaceRaisedGradient: ["#17151C", "#111015"],
    bubble: ["#1A1724", "#15121E"],
  },
  grafite: {
    bg: "#121116",
    surface: "#1A1920",
    surfaceRaised: "#222029",
    surfacePressed: "#2A2832",
    glass: "rgba(26,25,32,0.9)",
    line: "#2E2B36",
    lineStrong: "#403B4A",
    lineControl: "#6A6578",
    text: "#EEEBF5",
    muted: "#A9A3BB",
    faint: "#8E88A5",
    surfaceGradient: ["#1D1C23", "#18171D"],
    surfaceRaisedGradient: ["#25232C", "#1F1D25"],
    bubble: ["#28243A", "#221E31"],
  },
} as const satisfies Record<ThemeName, unknown>;

/**
 * Cores de destaque: a mesma escala (950 → 200) em quatro tons. O 600 é o fundo dos botões (texto branco ≥ 5:1),
 * 300 e 400 servem de texto sobre o fundo, 500 só para linhas e brilhos. orchid é o acento quente de cada tom.
 */
export const ACCENTS = {
  violeta: { 950: "#130B26", 900: "#1E1240", 800: "#2F1C64", 700: "#4A2B9B", 600: "#6236D4", 500: "#8461F0", 400: "#A58BF7", 300: "#C7B7FA", 200: "#E4DBFD", orchid: "#B65CF2", primary: ["#7246E4", "#5A30CB"], primaryPressed: ["#6A40DC", "#4E28B8"] },
  orquidea: { 950: "#1E0B29", 900: "#2E1240", 800: "#481C64", 700: "#6E2B98", 600: "#8A32C4", 500: "#B05CEB", 400: "#C88BF4", 300: "#DFB9F9", 200: "#EFDCFC", orchid: "#E070C8", primary: ["#9A42D6", "#8030BC"], primaryPressed: ["#9038CC", "#7028A8"] },
  cobre: { 950: "#24140A", 900: "#3A2112", 800: "#5C341C", 700: "#7A4824", 600: "#8F5229", 500: "#C98A5C", 400: "#DBA57C", 300: "#EDCAAE", 200: "#F6E3D4", orchid: "#E8A27A", primary: ["#9E5C2E", "#864C23"], primaryPressed: ["#945428", "#7A441F"] },
  indigo: { 950: "#0B1026", 900: "#121A40", 800: "#1D2B66", 700: "#2C409B", 600: "#3A55CC", 500: "#6480F0", 400: "#8CA2F6", 300: "#BAC7FA", 200: "#DDE3FD", orchid: "#7E9CFF", primary: ["#4864DC", "#3650C4"], primaryPressed: ["#405CD2", "#2E46B2"] },
} as const satisfies Record<AccentName, unknown>;

const N = NEUTRALS[appearance.theme];
const A = ACCENTS[appearance.accent];

/** "#RRGGBB" + opacidade → "rgba(...)" (para tingir com a cor de destaque escolhida). */
export function alpha(hex: string, opacity: number) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return hex;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${opacity})`;
}

export const colors = {
  bg: N.bg,
  /** Topo das telas e cabeçalhos: o mesmo fundo (o fundo não é mais tingido). */
  bgTop: N.bg,
  surface: N.surface,
  surfaceRaised: N.surfaceRaised,
  surfacePressed: N.surfacePressed,
  glass: N.glass,

  line: N.line,
  lineStrong: N.lineStrong,
  /** Borda de campo, chip e botão secundário: ~3:1 contra o fundo (o mínimo para enxergar o contorno de um controle). */
  lineControl: N.lineControl,

  /** Escala da cor de destaque (o nome "violet" ficou da v3; o tom segue a escolha da pessoa). */
  violet950: A[950],
  violet900: A[900],
  violet800: A[800],
  violet700: A[700],
  violet600: A[600],
  violet500: A[500],
  violet400: A[400],
  violet300: A[300],
  violet200: A[200],
  /** Acento quente da Kally (nunca para texto). */
  orchid: A.orchid,

  text: N.text,
  muted: N.muted,
  faint: N.faint,

  danger: "#F2777A",
  dangerSoft: "#2A1013",
  success: "#8FDDB0",
  successSoft: "#0F2419",
  warning: "#E8C07D",
  warningSoft: "#2A2010",
};

/**
 * Papéis de texto e de destaque (caderno de estudo, 12/12/2026). Telas novas usam estes nomes em vez de violet*:
 * o destaque fica para a ação principal, a seleção e a Kally; o resto é neutro.
 */
export const ink = {
  text: colors.text,
  muted: colors.muted,
  faint: colors.faint,
  accent: colors.violet300,
  onAccent: "#FFFFFF",
};

export const accent = {
  primary: colors.violet600,
  primaryText: colors.violet300,
  primaryPressed: colors.violet700,
  primarySoft: colors.violet900,
  ring: colors.violet400,
};

/** Destaque translúcido para seleção e estados ativos (sem pintar superfícies inteiras). */
export const tint = {
  /** Fundo de item selecionado (aba, chip, linha). */
  selected: alpha(colors.violet500, 0.16),
  /** Borda de item selecionado. */
  selectedBorder: alpha(colors.violet400, 0.38),
  /** Toque/hover em superfícies neutras. */
  pressed: "rgba(255,255,255,0.05)",
};

/** Painéis translúcidos sobre o fundo: figuras e símbolo dentro dos posts, quadros de destaque. */
export const panels = {
  /** Quadro pequeno (símbolo ou figura ao lado do texto). */
  tile: alpha(colors.violet950, 0.55),
  /** Quadro grande (figura sozinha, símbolo interativo). */
  stage: "rgba(10,7,18,0.6)",
  border: alpha(colors.violet400, 0.22),
};

/** Gradientes (início → fim). Sempre discretos: profundidade, não decoração. */
export const gradients = {
  /** Fundo das telas: cor única (mantido como par para quem desenha o fundo). */
  screen: [colors.bg, colors.bg] as const,
  /** Botão primário e envio: cor de destaque quase chapada, com luz leve no alto. */
  primary: A.primary,
  primaryPressed: A.primaryPressed,
  /** Corpo das superfícies: cinza escuro, um pouco mais claro no alto. */
  surface: N.surfaceGradient,
  surfaceRaised: N.surfaceRaisedGradient,
  /** Borda das superfícies: fio claro e neutro que se apaga para baixo. */
  // Contorno das superfícies: a cor de linha do tema (antes um brilho branco em degradê).
  border: [N.lineStrong, N.line] as const,
  borderActive: [alpha(colors.violet400, 0.62), alpha(colors.violet500, 0.2)] as const,
  /** Mensagens da pessoa: cinza escuro (a cor fica no fio da borda). */
  bubble: N.bubble,
};

/**
 * Fonte de leitura (pensamentos, títulos e respostas da Kally): Newsreader (padrão), Instrument Sans ou Atkinson
 * Hyperlegible (letras bem distintas, para dislexia e baixa visão). A interface fica sempre em Instrument Sans.
 */
export const READING = {
  serif: { serif: "Newsreader_400Regular", serifItalic: "Newsreader_400Regular_Italic", serifMedium: "Newsreader_500Medium" },
  sans: { serif: "InstrumentSans_400Regular", serifItalic: "InstrumentSans_400Regular_Italic", serifMedium: "InstrumentSans_500Medium" },
  facil: { serif: "AtkinsonHyperlegible_400Regular", serifItalic: "AtkinsonHyperlegible_400Regular_Italic", serifMedium: "AtkinsonHyperlegible_700Bold" },
} as const satisfies Record<ReadingFont, unknown>;

export const fonts = {
  ...READING[appearance.font],
  sans: "InstrumentSans_400Regular",
  sansMedium: "InstrumentSans_500Medium",
  sansSemibold: "InstrumentSans_600SemiBold",
} as const;

export const type = {
  hero: { fontFamily: fonts.serifMedium, fontSize: 34, lineHeight: 39, letterSpacing: -0.8 },
  display: { fontFamily: fonts.serif, fontSize: 40, lineHeight: 44, letterSpacing: -0.8 },
  title: { fontFamily: fonts.serifMedium, fontSize: 26, lineHeight: 32, letterSpacing: -0.4 },
  heading: { fontFamily: fonts.sansSemibold, fontSize: 19, lineHeight: 24, letterSpacing: -0.2 },
  body: { fontFamily: fonts.serif, fontSize: 17, lineHeight: 27 },
  ui: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 21 },
  uiMedium: { fontFamily: fonts.sansMedium, fontSize: 15, lineHeight: 21 },
  small: { fontFamily: fonts.sans, fontSize: 13, lineHeight: 18 },
  label: { fontFamily: fonts.sansMedium, fontSize: 11.5, lineHeight: 15, letterSpacing: 1.2, textTransform: "uppercase" as const },
  /** Rótulo de seção sem caixa alta (substitui label nas telas, aos poucos); 12 px é o menor tamanho de texto. */
  caption: { fontFamily: fonts.sansMedium, fontSize: 12.5, lineHeight: 17, letterSpacing: 0.1 },
} as const;

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48, huge: 64 } as const;

export const radius = { xs: 4, sm: 8, md: 14, lg: 22, xl: 24, pill: 999 } as const;

/** Área mínima de toque (44 pt): controles menores ganham hitSlop até chegar nela. */
export const hit = 44;

/**
 * Elevação. Sobre preto, sombra não aparece: a profundidade vem da superfície mais clara e do
 * fio da borda. Ficam só uma sombra preta para o que flutua e um brilho roxo contido.
 */
export const elevation = {
  card: { shadowColor: "#000", shadowOpacity: 0, shadowRadius: 0, shadowOffset: { width: 0, height: 0 }, elevation: 0 },
  float: { shadowColor: "#000", shadowOpacity: 0.7, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 10 },
  glow: { shadowColor: colors.violet500, shadowOpacity: 0.16, shadowRadius: 10, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
} as const;

export const motion = { fast: 140, base: 220, slow: 420 } as const;
