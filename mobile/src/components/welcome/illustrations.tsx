import type { ReactNode } from "react";
import { View } from "react-native";
import Svg, { Circle, G, Line, Path, Rect, Text } from "react-native-svg";
import { colors, fonts } from "@/theme/tokens";

/**
 * Ilustrações do post da página de boas-vindas (prévia 2 aprovada em 28/11/2026): desenhos no estilo do app, em SVG,
 * sem imagens para baixar. Os exemplos desenhados são recursos que o app tem (pastas com PDF, fonte nas respostas,
 * contas conferidas, flashcards, sabatina, prova anti-cola, estados do mapa, perfil e correções, convites).
 */

const C = {
  card: "#0E0D13",
  card2: "#121019",
  line10: "rgba(255,255,255,0.10)",
  line12: "rgba(255,255,255,0.12)",
  line14: "rgba(255,255,255,0.14)",
  line16: "rgba(255,255,255,0.16)",
  bubble: "#17151C",
  bubbleLine: "rgba(165,139,247,0.28)",
  highlight: "rgba(132,97,240,0.28)",
  successSoft: "rgba(143,221,176,0.12)",
};

type Weight = "regular" | "medium" | "semibold" | "serif";
const FAMILY: Record<Weight, string> = { regular: fonts.sans, medium: fonts.sansMedium, semibold: fonts.sansSemibold, serif: fonts.serif };

/** Texto do desenho com as fontes do app (no celular, peso de fonte vem da família, não de fontWeight). */
function T({ x, y, size, color = colors.text, weight = "regular", anchor, spacing, children }: { x: number; y: number; size: number; color?: string; weight?: Weight; anchor?: "start" | "middle" | "end"; spacing?: number; children: ReactNode }) {
  return (
    <Text x={x} y={y} fontSize={size} fill={color} fontFamily={FAMILY[weight]} textAnchor={anchor} letterSpacing={spacing}>
      {children}
    </Text>
  );
}

/** Caixa que mantém a proporção do desenho em qualquer largura. */
function Frame({ w, h, children }: { w: number; h: number; children: ReactNode }) {
  return (
    <View style={{ width: "100%", aspectRatio: w / h }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`}>
        {children}
      </Svg>
    </View>
  );
}

function Cite({ x, y, n }: { x: number; y: number; n: number }) {
  return (
    <G>
      <Rect x={x} y={y} width={18} height={18} rx={5} fill={colors.violet900} />
      <T x={x + 9} y={y + 13} size={11} color={colors.violet200} weight="semibold" anchor="middle">{n}</T>
    </G>
  );
}

export function FoldersArt() {
  return (
    <Frame w={400} h={260}>
      <Rect x={34} y={70} width={230} height={150} rx={16} fill={C.card} stroke={C.line10} />
      <Rect x={50} y={52} width={230} height={150} rx={16} fill={C.card2} stroke={C.line12} />
      <Path d="M66 34 h58 l10 12 h130 a14 14 0 0 1 14 14 v112 a14 14 0 0 1 -14 14 h-188 a14 14 0 0 1 -14 -14 v-124 a14 14 0 0 1 14 -14z" fill={colors.violet900} stroke={colors.violet700} />
      <T x={84} y={76} size={17} color={colors.violet200} weight="semibold">Biologia</T>
      <T x={84} y={96} size={12} color={colors.violet300}>23 notas · 4 PDFs · revisada ontem</T>
      <Rect x={84} y={110} width={168} height={26} rx={8} fill={colors.violet950} stroke={colors.violet800} />
      <T x={96} y={127} size={12.5} weight="serif">Mitose gera duas células iguais</T>
      <Rect x={84} y={142} width={168} height={26} rx={8} fill={colors.violet950} stroke={colors.violet800} />
      <T x={96} y={159} size={12.5} weight="serif">Meiose: 4 células haploides</T>
      <G transform="translate(286 70)">
        <Rect width={86} height={104} rx={10} fill={colors.surfaceRaised} stroke={C.line16} />
        <Rect x={12} y={16} width={62} height={5} rx={2.5} fill={colors.lineStrong} />
        <Rect x={12} y={28} width={50} height={5} rx={2.5} fill={colors.lineStrong} />
        <Rect x={12} y={40} width={58} height={5} rx={2.5} fill={colors.lineStrong} />
        <Rect x={12} y={52} width={40} height={5} rx={2.5} fill={colors.lineStrong} />
        <Rect x={12} y={74} width={34} height={18} rx={5} fill={colors.violet600} />
        <T x={18} y={87} size={10.5} color="#FFFFFF" weight="semibold">PDF</T>
      </G>
      <G transform="translate(300 186)">
        <Rect width={72} height={40} rx={10} fill={colors.surfaceRaised} stroke={C.line16} />
        <Rect x={10} y={11} width={30} height={18} rx={5} fill={colors.violet800} />
        <T x={14} y={24} size={9.5} color={colors.violet200} weight="semibold">DOCX</T>
      </G>
      <T x={40} y={244} size={11.5} color={colors.faint}>Física · 12 notas</T>
      <T x={150} y={244} size={11.5} color={colors.faint}>História · 8 notas</T>
    </Frame>
  );
}

export function SourcesArt() {
  return (
    <Frame w={400} h={260}>
      <Rect x={160} y={24} width={210} height={40} rx={16} fill={C.bubble} stroke={C.bubbleLine} />
      <T x={176} y={49} size={13}>o que cai sobre meiose na P2?</T>
      <Circle cx={36} cy={88} r={4.5} fill={colors.violet500} />
      <T x={46} y={92} size={11.5} color={colors.violet300}>Kally</T>
      <T x={30} y={118} size={15} weight="serif">Pelo plano de ensino, a P2 cobre</T>
      <T x={30} y={140} size={15} weight="serif">meiose e gametogênese</T>
      <Cite x={196} y={127} n={1} />
      <T x={30} y={162} size={15} weight="serif">e você já anotou as fases</T>
      <Cite x={196} y={149} n={2} />
      <G transform="translate(150 182)">
        <Rect width={226} height={62} rx={14} fill={colors.violet950} stroke={colors.violet800} />
        <Cite x={12} y={12} n={1} />
        <T x={38} y={25} size={12} color={colors.violet200} weight="semibold">Plano de ensino.pdf · p. 3</T>
        <Rect x={12} y={38} width={200} height={12} rx={3} fill={C.highlight} />
        <T x={16} y={48} size={10.5} weight="serif">"P2: meiose, gametogênese e herança"</T>
      </G>
    </Frame>
  );
}

export function QuizTile() {
  return (
    <Frame w={200} h={120}>
      <T x={16} y={26} size={10.5} color={colors.muted}>Um resistor de 10 Ω com 2 A…</T>
      <Rect x={16} y={36} width={168} height={20} rx={6} fill={colors.surface} stroke={C.line10} />
      <T x={26} y={50} size={10.5}>5 V</T>
      <Rect x={16} y={61} width={168} height={20} rx={6} fill={C.successSoft} stroke={colors.success} />
      <T x={26} y={75} size={10.5}>20 V</T>
      <T x={134} y={75} size={9.5} color={colors.success} weight="semibold">conferida</T>
      <Rect x={16} y={86} width={168} height={20} rx={6} fill={colors.surface} stroke={C.line10} />
      <T x={26} y={100} size={10.5}>12 V</T>
    </Frame>
  );
}

export function CardsTile() {
  return (
    <Frame w={200} h={120}>
      <Rect x={40} y={22} width={120} height={76} rx={12} fill={colors.surfaceRaised} stroke={C.line14} transform="rotate(-6 100 60)" />
      <Rect x={40} y={22} width={120} height={76} rx={12} fill={colors.violet950} stroke={colors.violet800} />
      <T x={100} y={52} size={9} color={colors.violet300} anchor="middle" spacing={1.5}>RESPOSTA</T>
      <T x={100} y={72} size={13} color={colors.violet200} weight="serif" anchor="middle">Prófase I</T>
      <T x={40} y={114} size={10} color={colors.success}>sabia 9</T>
      <T x={118} y={114} size={10} color={colors.warning}>revisar 3</T>
    </Frame>
  );
}

export function GrillTile() {
  return (
    <Frame w={200} h={120}>
      <Rect x={16} y={18} width={150} height={34} rx={12} fill={C.bubble} stroke={C.line10} />
      <T x={26} y={39} size={11.5} weight="serif">Por que a meiose reduz…?</T>
      <Rect x={44} y={62} width={140} height={40} rx={12} fill={colors.violet900} stroke={colors.violet700} />
      <T x={54} y={80} size={10.5} color={colors.violet200} weight="semibold">Quase.</T>
      <T x={54} y={94} size={10} color={colors.violet300}>Falta uma parte. Qual?</T>
    </Frame>
  );
}

export function ExamTile() {
  return (
    <Frame w={200} h={120}>
      <Rect x={24} y={16} width={152} height={90} rx={12} fill={colors.surface} stroke={C.line14} />
      <T x={36} y={38} size={11} weight="semibold">Prova · Física</T>
      <Rect x={118} y={26} width={48} height={18} rx={9} fill={colors.violet900} />
      <T x={142} y={39} size={10} color={colors.violet200} anchor="middle">18:42</T>
      <Rect x={36} y={52} width={110} height={6} rx={3} fill={colors.lineStrong} />
      <Rect x={36} y={64} width={90} height={6} rx={3} fill={colors.lineStrong} />
      <Rect x={36} y={80} width={60} height={16} rx={5} fill={colors.violet800} />
      <T x={42} y={92} size={9} color={colors.violet200}>versão B</T>
      <Rect x={102} y={80} width={62} height={16} rx={5} fill={colors.surfaceRaised} stroke={C.line12} />
      <T x={108} y={92} size={9} color={colors.muted}>gabarito: fim</T>
    </Frame>
  );
}

function Pill({ x, y, w, label, stroke, fill = colors.violet950, color = colors.violet200, h = 28, size = 12 }: { x: number; y: number; w: number; label: string; stroke: string; fill?: string; color?: string; h?: number; size?: number }) {
  return (
    <G>
      <Rect x={x} y={y} width={w} height={h} rx={h / 2} fill={fill} stroke={stroke} />
      <T x={x + w / 2} y={y + h / 2 + size * 0.36} size={size} color={color} weight="medium" anchor="middle">{label}</T>
    </G>
  );
}

export function MapArt() {
  return (
    <Frame w={400} h={260}>
      <G stroke={colors.violet500} strokeOpacity={0.55} strokeWidth={1.4}>
        <Line x1={200} y1={130} x2={96} y2={62} />
        <Line x1={200} y1={130} x2={306} y2={58} />
        <Line x1={200} y1={130} x2={86} y2={190} />
        <Line x1={200} y1={130} x2={314} y2={196} />
        <Line x1={96} y1={62} x2={60} y2={118} />
        <Line x1={306} y1={58} x2={352} y2={120} />
        <Line x1={314} y1={196} x2={236} y2={226} />
      </G>
      <Pill x={158} y={114} w={84} h={32} label="Biologia" stroke={colors.violet500} fill={colors.violet600} color="#FFFFFF" />
      <Pill x={56} y={48} w={80} label="Mitose ✓" stroke={colors.success} />
      <Pill x={262} y={44} w={88} label="Meiose ✓" stroke={colors.success} />
      <Pill x={40} y={176} w={92} label="Genética" stroke={colors.violet700} />
      <Pill x={268} y={182} w={92} label="Herança" stroke={colors.warning} />
      <Pill x={24} y={106} w={72} h={24} size={11} label="Células" stroke={colors.violet700} fill={colors.surface} color={colors.violet300} />
      <Pill x={316} y={108} w={72} h={24} size={11} label="Gametas" stroke={colors.violet700} fill={colors.surface} color={colors.violet300} />
      <Pill x={198} y={214} w={76} h={24} size={11} label="Mendel" stroke={colors.violet700} fill={colors.surface} color={colors.violet300} />
      <Circle cx={30} cy={246} r={4} fill={colors.success} />
      <T x={40} y={250} size={10.5} color={colors.muted}>dominado</T>
      <Circle cx={110} cy={246} r={4} fill={colors.violet500} />
      <T x={120} y={250} size={10.5} color={colors.muted}>estudando</T>
      <Circle cx={190} cy={246} r={4} fill={colors.warning} />
      <T x={200} y={250} size={10.5} color={colors.muted}>com dificuldade</T>
    </Frame>
  );
}

export function ProfileArt() {
  const items = ["Enfermagem, 3º semestre", "Estuda no ônibus, 30 minutos por dia", "Prefere exemplos do hospital", "Tom direto, sem enrolação"];
  return (
    <Frame w={400} h={260}>
      <Rect x={40} y={26} width={320} height={168} rx={18} fill={C.card} stroke={C.line12} />
      <T x={62} y={58} size={10} color={colors.violet300} spacing={1.6}>COMO A KALLY TE CONHECE</T>
      {items.map((item, i) => (
        <G key={item}>
          <Circle cx={66} cy={84 + i * 28} r={3} fill={colors.violet500} />
          <T x={78} y={88 + i * 28} size={13} weight="serif">{item}</T>
        </G>
      ))}
      <G transform="translate(96 206)">
        <Rect width={268} height={36} rx={12} fill={colors.violet900} stroke={colors.violet700} />
        <T x={14} y={23} size={11.5} color={colors.violet200} weight="semibold">Correção guardada:</T>
        <T x={132} y={23} size={11.5} color={colors.violet200}>a P2 é dia 12, não 15</T>
      </G>
    </Frame>
  );
}

export function GroupArt() {
  const people: [number, number, string, string][] = [
    [96, 70, "A", colors.violet700],
    [304, 70, "J", colors.violet700],
    [80, 176, "M", colors.violet700],
    [320, 176, "L", colors.violet700],
    [200, 216, "você", colors.success],
  ];
  return (
    <Frame w={400} h={260}>
      <G stroke={colors.violet700} strokeWidth={1.2} strokeDasharray="3 4">
        {people.map(([x, y]) => (
          <Line key={`${x}-${y}`} x1={200} y1={128} x2={x} y2={y} />
        ))}
      </G>
      <Rect x={152} y={92} width={96} height={72} rx={20} fill={colors.violet600} stroke={colors.violet500} />
      <T x={200} y={124} size={13} color="#FFFFFF" weight="semibold" anchor="middle">Turma 3B</T>
      <T x={200} y={144} size={11} color={colors.violet200} anchor="middle">28 pessoas</T>
      {people.map(([x, y, label, stroke]) => (
        <G key={label}>
          <Circle cx={x} cy={y} r={20} fill={colors.violet900} stroke={stroke} />
          <T x={x} y={y + 5} size={label.length > 1 ? 11 : 13} color={colors.violet200} weight="semibold" anchor="middle">{label}</T>
        </G>
      ))}
      <G transform="translate(236 216)">
        <Rect width={140} height={30} rx={10} fill={colors.surfaceRaised} stroke={C.line14} />
        <T x={12} y={20} size={11} color={colors.muted}>convite: ABCD-EFGH</T>
      </G>
    </Frame>
  );
}
