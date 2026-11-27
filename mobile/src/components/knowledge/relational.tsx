import { useEffect, useRef } from "react";
import Graph from "graphology";
import forceAtlas2 from "graphology-layout-forceatlas2";
import Sigma from "sigma";
import { animateNodes } from "sigma/utils";
import { layerDashed, layerPlain, sdfCircle, sdfDiamond } from "sigma/rendering";
import { folderTone } from "@shared/color";
import { ownIconSvg, type OwnIconKind } from "./own-icons";
import { kindOf, passes, type GraphIndex, type KindFilter, type KnowledgeGraph } from "@/lib/knowledge";

/**
 * Modo Relacional (carregado só quando escolhido): agrupamentos orgânicos por tema, como no Obsidian. No tema novo
 * (27/11): cada pasta é uma cápsula de vidro escuro com borda e brilho no tom dela; tópicos são um ponto com o anel do
 * domínio (sálvia, lavanda, âmbar); materiais, losangos pequenos cor de ardósia. Hierarquia em linha fina tingida pelo
 * tom da pasta, relação entre conhecimentos tracejada. O layout (ForceAtlas2) roda um número fixo de iterações e para: nada fica se mexendo depois. Rótulos dos
 * tópicos e materiais aparecem conforme a aproximação. Ao abrir, a arrumação (arrange) põe os itens de cada pasta em
 * anel e leque em volta dela e afasta os grupos, em pixels da tela que vai mostrá-los: nada fica sobre um nome.
 */

export type RelationalProps = {
  graph: KnowledgeGraph;
  index: GraphIndex;
  kinds: Set<KindFilter>;
  selected: string | null;
  focus: Set<string> | null;
  camera: { seq: number; target: string | "all"; subtree?: boolean } | null;
  onNodeClick: (id: string) => void;
  onPaneClick: () => void;
  onReady: (api: { zoomIn: () => void; zoomOut: () => void; fit: () => void }) => void;
  /** largura dos painéis abertos sobre o canvas: a câmera enquadra no espaço livre entre eles */
  insets: { left: number; right: number };
  onStats?: (s: { nodes: number; layoutMs: number }) => void;
};

const COLORS = {
  material: "#8F8AA6",
  label: "#F2EFFA",
  labelTopic: "#C9C3DA",
  labelFaint: "#948EAA",
  capsule: "rgba(16,14,22,0.92)",
  related: "rgba(199,183,250,0.75)",
  dim: "rgba(60,56,72,0.35)",
  transparent: "rgba(0,0,0,0)",
};
/** Domínio do tópico: os mesmos tons da aba Estudos. */
const MASTERY_TONE: Record<string, string> = { dominado: "#9CC4A4", estudando: "#B9A6F0", dificuldade: "#D4B07A" };

function withAlpha(hex: string, a: number) {
  const h = /^#[0-9a-f]{6}$/i.test(hex) ? hex : "#A3A0B8";
  return `rgba(${parseInt(h.slice(1, 3), 16)},${parseInt(h.slice(3, 5), 16)},${parseInt(h.slice(5, 7), 16)},${a})`;
}

/** Posições guardadas por recorte do grafo: trocar de modo e voltar não reorganiza tudo. */
const positionCache = new Map<string, Map<string, { x: number; y: number }>>();

function hash01(id: string, salt: number) {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10_000) / 10_000;
}

function buildGraph(data: KnowledgeGraph, index: GraphIndex, kinds: Set<KindFilter>) {
  const g = new Graph({ type: "undirected", multi: false });
  const themes = index.themes.filter((t) => passes(index.byId.get(t)!, kinds));
  const angleOf = new Map(themes.map((t, i) => [t, (i / Math.max(1, themes.length)) * Math.PI * 2]));
  const R = 60 + themes.length * 18;
  for (const n of data.nodes) {
    if (!passes(n, kinds)) continue;
    const kind = kindOf(n);
    const a = angleOf.get(n.themeId) ?? hash01(n.themeId, 1) * Math.PI * 2;
    // Ponto de partida: cada tema no seu setor do círculo, os filhos perto dele (determinístico, sem Math.random).
    const spread = n.type === "THEME" ? 0 : 22 + hash01(n.id, 2) * 34;
    const jitter = hash01(n.id, 3) * Math.PI * 2;
    const tone = folderTone(index.byId.get(n.themeId)?.color ?? n.color);
    const isTheme = n.type === "THEME";
    const isTopic = kind === "topic";
    const mastery = MASTERY_TONE[n.mastery ?? "estudando"];
    g.addNode(n.id, {
      x: Math.cos(a) * R + Math.cos(jitter) * spread,
      y: Math.sin(a) * R + Math.sin(jitter) * spread,
      size: isTheme ? 6.5 : isTopic ? 4.5 : 3.4,
      // A pasta é desenhada pelo ícone dentro da cápsula; o ponto do nó some nela (fica só como âncora das linhas).
      color: isTheme ? COLORS.capsule : isTopic ? mastery : COLORS.material,
      shape: isTheme || isTopic ? "circle" : "diamond",
      label: n.label,
      labelColor: isTheme ? COLORS.label : isTopic ? COLORS.labelTopic : COLORS.labelFaint,
      labelSize: isTheme ? 14 : isTopic ? 12.5 : 11.5,
      // A pasta tem o nome centrado no próprio nó: a cápsula fica em volta dele e as ligações saem de trás dela (com o
      // nome à direita, elas saíam do canto do ícone e cruzavam a cápsula).
      labelPos: isTheme ? "over" : "below",
      themeId: n.themeId,
      // Cápsula de vidro (pasta) e anel do domínio (tópico): o fundo do nó desenhado pelo Sigma.
      bdVis: isTheme || isTopic ? "visible" : "hidden",
      // Pasta: o fundo cobre só nome + ícone (com o nó junto, o círculo dele fazia um calombo no meio da cápsula).
      bdArea: isTheme ? "label" : "node",
      bdColor: isTheme ? COLORS.capsule : COLORS.transparent,
      bdBorder: isTheme ? withAlpha(tone, 0.55) : withAlpha(mastery, 0.6),
      bdBorderWidth: isTheme ? 1.2 : 1.4,
      bdShadow: isTheme ? withAlpha(tone, 0.32) : COLORS.transparent,
      bdBlur: isTheme ? 18 : 0,
      bdPadding: isTheme ? 7 : 3,
      bdRadius: isTheme ? 15 : 7.5,
      tone,
      kind: n.type,
      // Ícone próprio ao lado do nome: pasta (no tom dela) e o tipo de cada material. Tópico já é o anel do domínio.
      attach: isTopic ? null : "icone",
      iconKind: (isTheme ? (n.virtual ? "grupo" : "pastas") : n.type === "POST" ? (n.draft ? "rascunho" : "pensamentos") : n.resource === "artefato" ? "artefatos" : n.resource === "conversa" ? "conversas" : "materiais") as OwnIconKind,
      iconColor: isTheme ? tone : COLORS.labelFaint,
    });
  }
  for (const e of data.edges) {
    if (!g.hasNode(e.source) || !g.hasNode(e.target) || g.hasEdge(e.source, e.target)) continue;
    const related = e.type === "RELATED_TO" || e.type === "PREREQUISITE";
    const tone = (g.getNodeAttribute(e.source, "tone") as string) ?? "#A3A0B8";
    g.addEdge(e.source, e.target, {
      related,
      color: related ? COLORS.transparent : withAlpha(tone, 0.22),
      dashColor: related ? COLORS.related : COLORS.transparent,
      dash: related ? 4 : 0,
      gap: related ? 4 : 0,
      size: related ? 1.5 : 1,
      // Hierarquia puxa mais (mantém o agrupamento); relação entre temas puxa pouco (aproxima sem misturar).
      weight: related ? 0.25 : 1,
    });
  }
  return g;
}

function layout(g: Graph, key: string) {
  const cached = positionCache.get(key);
  if (cached) {
    g.forEachNode((n) => {
      const p = cached.get(n);
      if (p) g.mergeNodeAttributes(n, p);
    });
    return 0;
  }
  const started = performance.now();
  const settings = forceAtlas2.inferSettings(g);
  forceAtlas2.assign(g, {
    iterations: 200,
    getEdgeWeight: "weight",
    // Medido no grafo de 500 nós (distância média ao próprio tema ÷ distância entre temas): 0,65 com LinLog + hubs
    // distribuídos (temas no centro, materiais num anel) e 0,22 com estes valores, cada tema cercado dos seus itens.
    settings: { ...settings, linLogMode: false, gravity: 0.3, scalingRatio: 20, slowDown: 3, adjustSizes: false, barnesHutOptimize: g.order > 300, outboundAttractionDistribution: false },
  });
  let i = 0;
  g.forEachNode((n, a) => {
    if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) g.mergeNodeAttributes(n, { x: Math.cos(i) * 10, y: Math.sin(i) * 10 });
    i += 1;
  });
  const positions = new Map<string, { x: number; y: number }>();
  g.forEachNode((n, a) => positions.set(n, { x: a.x, y: a.y }));
  if (positionCache.size > 12) positionCache.delete(positionCache.keys().next().value!);
  positionCache.set(key, positions);
  return Math.round(performance.now() - started);
}

/* ---------- Geometria na tela ----------
 * As cápsulas, os ícones e os pontos têm tamanho fixo em pixels; as posições do grafo, não. Por isso o enquadramento e
 * a arrumação abaixo trabalham com as duas medidas: a posição vem do grafo e a área ocupada vem em pixels. */

const ICON_THEME = 16;
const ICON_ITEM = 13;
const THEME_LABEL_SIZE = 14;
const THEME_PAD = 7;
const THEME_LABEL_PAD = 6;
/** Folga que nenhum outro nó invade em volta de uma cápsula. */
const CAPSULE_MARGIN = 8;
/** Distância mínima entre a borda da cápsula e o anel dos filhos da pasta. */
const RING_GAP = 22;
/** Espaço de cada item no anel (pixels de arco); um tópico com filhos ocupa mais, para o leque dele abrir. */
const SLOT_LEAF = 17;
const SLOT_PER_CHILD = 10;
/** Leque dos filhos de um tópico: distância ao pai e espaço de cada um. */
const FAN_RADIUS = 22;
const FAN_SPACING = 12;
/** Folga entre as caixas de dois grupos (pasta e o que é dela). */
const GROUP_MARGIN = 14;
/** Acima disto o mapa é para explorar com zoom: só tira os nós de baixo das cápsulas, sem anéis nem afastar grupos. */
const ARRANGE_LIMIT = 300;

type Box = { l: number; r: number; t: number; b: number };
type Px = { x: number; y: number };

let measureCtx: CanvasRenderingContext2D | null | undefined;
/** Meia largura e meia altura da cápsula (nome + ícone centrados no nó), em pixels. */
function capsuleHalf(label: string) {
  if (measureCtx === undefined) measureCtx = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
  let text = label.length * THEME_LABEL_SIZE * 0.55;
  if (measureCtx) {
    measureCtx.font = `${THEME_LABEL_SIZE}px "Instrument Sans", system-ui, sans-serif`;
    text = measureCtx.measureText(label).width;
  }
  return { hw: (text + ICON_THEME + 2) / 2 + THEME_PAD + THEME_LABEL_PAD, hh: ICON_THEME / 2 + THEME_PAD + THEME_LABEL_PAD / 2 };
}

/** Área que o nó ocupa na tela em volta do centro dele (pixels): cápsula da pasta, ou ponto com o nome embaixo. */
function nodeBox(attrs: Record<string, unknown>): Box {
  if (attrs.kind === "THEME") {
    const { hw, hh } = capsuleHalf(String(attrs.label ?? ""));
    return { l: hw, r: hw, t: hh, b: hh };
  }
  const s = Number(attrs.size ?? 4) + 3;
  return { l: s, r: s, t: s, b: s + 6 };
}

type CameraState = { x: number; y: number; ratio: number; angle: number };
type Free = { x0: number; x1: number; y0: number; y1: number };

/**
 * Estado de câmera que enquadra os nós no espaço livre contando a área de cada um em pixels (antes só o centro
 * contava: a cápsula de "Visões de mundo" saía cortada à direita). Busca a maior aproximação em que tudo cabe.
 */
function fitCamera(renderer: Sigma, keys: string[], free: Free, fixedRatio?: number): CameraState | null {
  const g = renderer.getGraph();
  const items = keys.flatMap((k) => {
    const d = renderer.getNodeDisplayData(k);
    return d && Number.isFinite(d.x) && Number.isFinite(d.y) ? [{ p: { x: d.x, y: d.y }, box: nodeBox(g.getNodeAttributes(k)) }] : [];
  });
  if (!items.length) return null;
  const bbox = (state: CameraState) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const it of items) {
      const v = renderer.framedGraphToViewport(it.p, { cameraState: state });
      x0 = Math.min(x0, v.x - it.box.l);
      x1 = Math.max(x1, v.x + it.box.r);
      y0 = Math.min(y0, v.y - it.box.t);
      y1 = Math.max(y1, v.y + it.box.b);
    }
    return { x0, x1, y0, y1 };
  };
  const fits = (ratio: number) => {
    const b = bbox({ x: 0.5, y: 0.5, ratio, angle: 0 });
    return b.x1 - b.x0 <= free.x1 - free.x0 && b.y1 - b.y0 <= free.y1 - free.y0;
  };
  let ratio = fixedRatio;
  if (ratio == null) {
    // A largura ocupada diminui sempre que a câmera se afasta: busca binária (em escala log) pela menor razão que cabe.
    let lo = Math.log(0.08);
    let hi = Math.log(4);
    if (fits(Math.exp(lo))) hi = lo;
    else if (!fits(Math.exp(hi))) lo = hi;
    for (let i = 0; i < 28 && hi - lo > 1e-4; i++) {
      const mid = (lo + hi) / 2;
      if (fits(Math.exp(mid))) hi = mid;
      else lo = mid;
    }
    ratio = Math.exp(hi);
  }
  const state: CameraState = { x: 0.5, y: 0.5, ratio, angle: 0 };
  const b = bbox(state);
  // Pixels por unidade do grafo enquadrado, em cada eixo (o y da tela é invertido).
  const o = renderer.framedGraphToViewport({ x: 0.5, y: 0.5 }, { cameraState: state });
  const ux = (renderer.framedGraphToViewport({ x: 0.6, y: 0.5 }, { cameraState: state }).x - o.x) / 0.1;
  const uy = (renderer.framedGraphToViewport({ x: 0.5, y: 0.6 }, { cameraState: state }).y - o.y) / 0.1;
  state.x += ((b.x0 + b.x1) / 2 - (free.x0 + free.x1) / 2) / ux;
  state.y += ((b.y0 + b.y1) / 2 - (free.y0 + free.y1) / 2) / uy;
  return [state.x, state.y, state.ratio].every(Number.isFinite) ? state : null;
}

/** Ponto da elipse (semi-eixos a, b) na posição s do perímetro (0 a 1), por tabela de comprimento de arco. */
function ellipseWalker(a: number, b: number) {
  const N = 180;
  const pts: Px[] = [];
  const cum: number[] = [0];
  for (let i = 0; i <= N; i++) pts.push({ x: Math.cos((i / N) * Math.PI * 2) * a, y: Math.sin((i / N) * Math.PI * 2) * b });
  for (let i = 1; i <= N; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const total = cum[N];
  return {
    total,
    /** posição no perímetro (0 a 1) do ponto da elipse na direção do ângulo dado */
    at(angle: number) {
      const t = (Math.atan2(Math.sin(angle) / b, Math.cos(angle) / a) + Math.PI * 2) % (Math.PI * 2);
      return cum[Math.min(N, Math.round((t / (Math.PI * 2)) * N))] / total;
    },
    point(s: number): Px {
      const target = (((s % 1) + 1) % 1) * total;
      let i = 1;
      while (i < N && cum[i] < target) i++;
      const k = (target - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]);
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * k, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * k };
    },
  };
}

type Rect = { x0: number; x1: number; y0: number; y1: number };

/**
 * Arrumação em pixels de tela (y para baixo), com as pastas onde o layout as pôs multiplicadas pela escala s:
 * 1. os filhos de cada pasta num anel em volta da cápsula, na ordem em que o layout os pôs (antes viravam uma estrela
 *    embolada, uns sobre os outros e sobre o nome da pasta);
 * 2. os filhos de cada tópico num leque aberto para fora, e assim por diante;
 * 3. grupos (a pasta e o que é dela) afastados até as caixas não se sobreporem; o grupo inteiro anda junto.
 */
function arrangePx(g: Graph, base: Map<string, Px>, s: Px) {
  const pos = new Map<string, Px>();
  g.forEachNode((n) => {
    const p = base.get(n) ?? { x: 0, y: 0 };
    pos.set(n, { x: p.x * s.x, y: -p.y * s.y });
  });
  const at = (n: string) => pos.get(n)!;
  const angleTo = (c: Px, p: Px) => Math.atan2(p.y - c.y, p.x - c.x);
  const themes = g.filterNodes((_n, a) => a.kind === "THEME");
  const placed = new Set<string>(themes);
  const kidsOf = (n: string) =>
    g.edges(n)
      .filter((e) => !g.getEdgeAttribute(e, "related"))
      .map((e) => g.opposite(n, e))
      .filter((c, i, all) => !placed.has(c) && all.indexOf(c) === i && g.getNodeAttribute(c, "kind") !== "THEME");
  const groups: string[][] = [];

  // Leque: filhos de um nó abertos para fora, na direção dir.
  const fan = (parent: string, dir: number, group: string[]) => {
    const kids = kidsOf(parent);
    if (!kids.length) return;
    kids.forEach((k) => placed.add(k));
    const c = at(parent);
    const rel = (k: string) => {
      const a = angleTo(c, at(k)) - dir;
      return Math.atan2(Math.sin(a), Math.cos(a));
    };
    kids.sort((p, q) => rel(p) - rel(q));
    const spread = Math.min(Math.PI * 0.9, Math.max(0.5, kids.length * 0.42));
    const radius = Math.max(FAN_RADIUS, (kids.length * FAN_SPACING) / spread);
    kids.forEach((k, i) => {
      const a = kids.length === 1 ? dir : dir - spread / 2 + (spread * (i + 0.5)) / kids.length;
      pos.set(k, { x: c.x + Math.cos(a) * radius, y: c.y + Math.sin(a) * radius });
      group.push(k);
    });
    for (const k of kids) fan(k, angleTo(c, at(k)), group);
  };

  for (const t of themes) {
    const group = [t];
    groups.push(group);
    const kids = kidsOf(t);
    if (!kids.length) continue;
    kids.forEach((k) => placed.add(k));
    const c = at(t);
    kids.sort((p, q) => angleTo(c, at(p)) - angleTo(c, at(q)));
    const slot = (k: string) => Math.max(SLOT_LEAF, kidsOf(k).length * SLOT_PER_CHILD);
    const slots = new Map(kids.map((k) => [k, slot(k)]));
    const need = kids.reduce((sum, k) => sum + slots.get(k)!, 0);
    const h = capsuleHalf(String(g.getNodeAttribute(t, "label") ?? ""));
    let gap = RING_GAP;
    let ring = ellipseWalker(h.hw + gap, h.hh + gap);
    while (ring.total < need && gap < 2000) {
      gap += 4;
      ring = ellipseWalker(h.hw + gap, h.hh + gap);
    }
    // Cada item no meio do seu espaço; o primeiro, na direção em que o layout o pôs.
    let cursor = ring.at(angleTo(c, at(kids[0]))) - slots.get(kids[0])! / 2 / ring.total;
    const extra = (ring.total - need) / kids.length;
    for (const k of kids) {
      const w = slots.get(k)! + extra;
      const p = ring.point(cursor + w / 2 / ring.total);
      pos.set(k, { x: c.x + p.x, y: c.y + p.y });
      group.push(k);
      cursor += w / ring.total;
    }
    for (const k of kids) fan(k, angleTo(c, at(k)), group);
  }
  // O que não pende de nenhuma pasta (raro) fica sozinho, onde o layout pôs.
  g.forEachNode((n) => {
    if (!placed.has(n)) groups.push([n]);
  });

  // Caixa de cada grupo (com a área de cada nó) e afastamento até nenhuma se sobrepor.
  const boxes = new Map<string, Box>();
  g.forEachNode((n, a) => boxes.set(n, nodeBox(a)));
  const rects: Rect[] = groups.map((members) => {
    const r = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    for (const n of members) {
      const p = at(n);
      const b = boxes.get(n)!;
      r.x0 = Math.min(r.x0, p.x - b.l);
      r.x1 = Math.max(r.x1, p.x + b.r);
      r.y0 = Math.min(r.y0, p.y - b.t);
      r.y1 = Math.max(r.y1, p.y + b.b);
    }
    return r;
  });
  const move = (i: number, dx: number, dy: number) => {
    for (const n of groups[i]) {
      const p = at(n);
      pos.set(n, { x: p.x + dx, y: p.y + dy });
    }
    const r = rects[i];
    r.x0 += dx;
    r.x1 += dx;
    r.y0 += dy;
    r.y1 += dy;
  };
  for (let iter = 0; iter < 200; iter++) {
    let moved = false;
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + GROUP_MARGIN;
        const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + GROUP_MARGIN;
        if (ox <= 0 || oy <= 0) continue;
        // Separa na direção entre as pastas (a orientação do layout fica), andando o mínimo para as caixas se
        // soltarem num dos eixos; cada grupo anda metade. Separar pelo eixo de menor sobreposição empilhava tudo.
        const ci = at(groups[i][0]);
        const cj = at(groups[j][0]);
        let dx = cj.x - ci.x;
        let dy = cj.y - ci.y;
        let d = Math.hypot(dx, dy);
        if (d < 1e-6) {
          dx = Math.cos(i + j);
          dy = Math.sin(i + j);
          d = 1;
        }
        dx /= d;
        dy /= d;
        const t = Math.min(Math.abs(dx) > 1e-3 ? ox / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-3 ? oy / Math.abs(dy) : Infinity);
        move(i, (-dx * t) / 2, (-dy * t) / 2);
        move(j, (dx * t) / 2, (dy * t) / 2);
        moved = true;
      }
    }
    if (!moved) break;
  }
  const all = rects.reduce((r, q) => ({ x0: Math.min(r.x0, q.x0), x1: Math.max(r.x1, q.x1), y0: Math.min(r.y0, q.y0), y1: Math.max(r.y1, q.y1) }), { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity });
  return { pos, width: all.x1 - all.x0, height: all.y1 - all.y0 };
}

/** Pixels por unidade das coordenadas do grafo, com a câmera dada (com sinal: o y da tela cresce para baixo). */
function pixelsPerUnit(renderer: Sigma, state: CameraState): Px {
  const a = renderer.graphToViewport({ x: 0, y: 0 }, { cameraState: state });
  const bx = renderer.graphToViewport({ x: 1, y: 0 }, { cameraState: state });
  const by = renderer.graphToViewport({ x: 0, y: 1 }, { cameraState: state });
  return { x: bx.x - a.x, y: by.y - a.y };
}

/** Nenhum nó embaixo de uma cápsula: sai pela borda mais próxima (u = pixels por unidade do grafo). */
function pushOutOfCapsules(g: Graph, u: Px) {
  const ax = Math.abs(u.x) || 1;
  const ay = Math.abs(u.y) || 1;
  const themes = g.filterNodes((_n, a) => a.kind === "THEME").map((t) => ({ t, h: capsuleHalf(String(g.getNodeAttribute(t, "label") ?? "")) }));
  // Primeiro as cápsulas entre si (um nome de pasta sobre o outro): cada grupo anda junto, pelo eixo mais curto.
  const members = new Map<string, string[]>();
  g.forEachNode((n, a) => {
    const t = String(a.themeId ?? n);
    members.set(t, [...(members.get(t) ?? []), n]);
  });
  const shift = (t: string, dx: number, dy: number) => {
    for (const n of members.get(t) ?? [t]) g.mergeNodeAttributes(n, { x: (g.getNodeAttribute(n, "x") as number) + dx, y: (g.getNodeAttribute(n, "y") as number) + dy });
  };
  for (let iter = 0; iter < 60; iter++) {
    let moved = false;
    for (let i = 0; i < themes.length; i++) {
      for (let j = i + 1; j < themes.length; j++) {
        const a = themes[i];
        const b = themes[j];
        const dx = ((g.getNodeAttribute(b.t, "x") as number) - (g.getNodeAttribute(a.t, "x") as number)) * ax;
        const dy = ((g.getNodeAttribute(b.t, "y") as number) - (g.getNodeAttribute(a.t, "y") as number)) * ay;
        const ox = a.h.hw + b.h.hw + CAPSULE_MARGIN - Math.abs(dx);
        const oy = a.h.hh + b.h.hh + CAPSULE_MARGIN - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        if (ox < oy) {
          const s = (dx >= 0 ? 1 : -1) * (ox / 2 + 0.5);
          shift(a.t, -s / ax, 0);
          shift(b.t, s / ax, 0);
        } else {
          const s = (dy >= 0 ? 1 : -1) * (oy / 2 + 0.5);
          shift(a.t, 0, -s / ay);
          shift(b.t, 0, s / ay);
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    g.forEachNode((n, a) => {
      if (a.kind === "THEME") return;
      const r = Number(a.size ?? 4) + 2;
      for (const { t, h } of themes) {
        const cx = g.getNodeAttribute(t, "x") as number;
        const cy = g.getNodeAttribute(t, "y") as number;
        const px = g.getNodeAttribute(n, "x") as number;
        const py = g.getNodeAttribute(n, "y") as number;
        const dx = (px - cx) * ax;
        const dy = (py - cy) * ay;
        const ex = h.hw + CAPSULE_MARGIN + r;
        const ey = h.hh + CAPSULE_MARGIN + r;
        if (Math.abs(dx) >= ex || Math.abs(dy) >= ey) continue;
        if (ex - Math.abs(dx) < ey - Math.abs(dy)) g.setNodeAttribute(n, "x", cx + ((dx >= 0 ? 1 : -1) * ex) / ax);
        else g.setNodeAttribute(n, "y", cy + ((dy >= 0 ? 1 : -1) * ey) / ay);
        moved = true;
      }
    });
    if (!moved) break;
  }
}

/**
 * Arruma o grafo para caber nesta tela: busca a maior escala do layout em que a arrumação (em pixels) cabe no espaço
 * livre e grava as posições em pixels no grafo. Se nem a mais compacta cabe, fica com ela (o mapa pede zoom).
 * Grafos grandes ficam com o layout, só sem nós embaixo das cápsulas.
 */
function arrange(g: Graph, base: Map<string, Px>, free: { width: number; height: number }) {
  if (g.order > ARRANGE_LIMIT) {
    g.forEachNode((n) => {
      const p = base.get(n);
      if (p) g.mergeNodeAttributes(n, p);
    });
    return;
  }
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of base.values()) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  }
  // Escala em que o layout puro ocupa o espaço livre, cada eixo no seu (no celular em pé, o layout estica na altura:
  // com a mesma escala nos dois, as pastas acabavam numa coluna só). A proporção fica entre 1:2 e 2:1.
  // Tela grande com grafo pequeno: as pastas não vão para os cantos (o tamanho máximo acompanha o conteúdo).
  const themeCount = g.filterNodes((_n, a) => a.kind === "THEME").length;
  const most = 200 * Math.sqrt(Math.max(1, themeCount)) + 30 * Math.sqrt(g.order);
  const sx = Math.min(free.width, most * 1.4) / Math.max(1e-6, x1 - x0);
  const sy = Math.min(free.height, most) / Math.max(1e-6, y1 - y0);
  const k = Math.min(sx, sy);
  const full = { x: Math.min(sx, k * 2), y: Math.min(sy, k * 2) };
  const scaled = (f: number) => ({ x: full.x * f, y: full.y * f });
  // A arrumação não cresce sempre junto com a escala (grupos se separam em direções diferentes), então testa uma
  // grade: fica com a maior escala em que tudo cabe; se nenhuma cabe, com a que menos passa da tela.
  const over = (r: { width: number; height: number }) => Math.max(r.width / free.width, r.height / free.height);
  let best: ReturnType<typeof arrangePx> | null = null;
  let bestOver = Infinity;
  for (let i = 0; i < 16; i++) {
    const r = arrangePx(g, base, scaled(Math.pow(0.8, i)));
    const o = over(r);
    if (o <= 1) {
      best = r;
      break;
    }
    if (o < bestOver) {
      best = r;
      bestOver = o;
    }
  }
  if (!best) return;
  // O grafo do Sigma tem o y para cima; a arrumação, o da tela.
  for (const [n, p] of best.pos) g.mergeNodeAttributes(n, { x: p.x, y: -p.y });
}

export default function RelationalMap(props: RelationalProps) {
  const container = useRef<HTMLDivElement>(null);
  const pulsesRef = useRef<HTMLCanvasElement>(null);
  const sigmaRef = useRef<Sigma | null>(null);
  const highlight = useRef<{ center: string | null; set: Set<string> | null; focus: Set<string> | null }>({ center: null, set: null, focus: null });
  const propsRef = useRef(props);
  propsRef.current = props;

  /** Leva a câmera para enquadrar os nós (ou centrar um, com zoom fixo) no espaço livre entre os painéis. */
  const freeArea = (renderer: Sigma): Free | null => {
    const { width, height } = renderer.getDimensions();
    const { left, right } = propsRef.current.insets;
    // Celular: margens menores (cada pixel conta) e a coluna de zoom no canto de baixo fica de fora.
    const narrow = width < 760;
    const side = narrow ? 14 : 36;
    const free = { x0: left + side, x1: width - right - side, y0: narrow ? 60 : 64, y1: height - (narrow ? 24 : 36) };
    return free.x1 - free.x0 < 80 || free.y1 - free.y0 < 80 ? null : free;
  };
  const frame = (renderer: Sigma, nodes: string[] | "all", options: { ratio?: number; duration?: number } = {}) => {
    const keys = nodes === "all" ? renderer.getGraph().nodes() : nodes;
    const free = freeArea(renderer);
    if (!free) return;
    let state = fitCamera(renderer, keys, free, options.ratio);
    // O grafo arrumado está em pixels: enquadrar tudo não aproxima além da escala da arrumação (sobrando tela, as
    // pastas iam para os cantos).
    if (state && nodes === "all" && options.ratio == null && renderer.getGraph().order <= ARRANGE_LIMIT) {
      const u = Math.abs(pixelsPerUnit(renderer, state).x);
      if (u > 1.1) state = fitCamera(renderer, keys, free, (state.ratio * u) / 1.1);
    }
    const camera = renderer.getCamera();
    // Conta que não fechou (tela sem tamanho, nó único): volta ao enquadramento padrão em vez de sumir com o mapa.
    if (!state) {
      void camera.reset({ duration: options.duration ?? 0 });
      return;
    }
    if (options.duration) void camera.animate(state, { duration: options.duration });
    else camera.setState(state);
  };

  const kindsKey = [...props.kinds].sort().join(",");
  useEffect(() => {
    if (!container.current) return;
    const g = buildGraph(props.graph, props.index, props.kinds);
    const key = `${props.graph.nodes.length}:${props.graph.edges.length}:${kindsKey}`;
    const layoutMs = layout(g, key);
    props.onStats?.({ nodes: g.order, layoutMs });

    const renderer = new Sigma(g, container.current, {
      primitives: {
        nodes: {
          shapes: [sdfCircle(), sdfDiamond()],
          labelAttachments: {
            icone: (ctx) => {
              const a = ctx.attributes as { iconKind?: OwnIconKind; iconColor?: string; kind?: string };
              // Tamanho em pixels CSS: o Sigma já multiplica o SVG pela densidade da tela. Multiplicar aqui também
              // dobrava a conta no iPhone (ícone de 48 px meio para fora da cápsula, cápsula inchada).
              return { type: "svg", svg: ownIconSvg(a.iconKind ?? "materiais", a.iconColor ?? COLORS.labelFaint, a.kind === "THEME" ? ICON_THEME : ICON_ITEM, 1.8) };
            },
          },
        },
        edges: {
          layers: [
            layerPlain({ color: { attribute: "color" } }),
            layerDashed({ dashSize: { attribute: "dash", default: 0 }, gapSize: { attribute: "gap", default: 0 }, dashColor: { attribute: "dashColor" } }),
          ],
        },
      },
      styles: {
        nodes: [
          {
            color: { attribute: "color" },
            size: { attribute: "size" },
            shape: { attribute: "shape" },
            label: { attribute: "label" },
            labelColor: { attribute: "labelColor" },
            labelSize: { attribute: "labelSize" },
            labelFont: "Instrument Sans, system-ui, sans-serif",
            labelPosition: { attribute: "labelPos", defaultValue: "below" },
            labelAttachment: { attribute: "attach", defaultValue: null },
            labelAttachmentPlacement: "left",
            backdropVisibility: { attribute: "bdVis", defaultValue: "hidden" },
            backdropArea: { attribute: "bdArea", defaultValue: "node" },
            backdropColor: { attribute: "bdColor", defaultValue: "rgba(0,0,0,0)" },
            backdropBorderColor: { attribute: "bdBorder", defaultValue: "rgba(0,0,0,0)" },
            backdropBorderWidth: { attribute: "bdBorderWidth", defaultValue: 0 },
            backdropShadowColor: { attribute: "bdShadow", defaultValue: "rgba(0,0,0,0)" },
            backdropShadowBlur: { attribute: "bdBlur", defaultValue: 0 },
            backdropPadding: { attribute: "bdPadding", defaultValue: 0 },
            // O raio não pode passar da metade da altura do fundo: maior que isso, o Sigma incha a caixa em vez de arredondá-la.
            backdropCornerRadius: { attribute: "bdRadius", defaultValue: 0 },
            backdropLabelPadding: 6,
          },
        ],
        edges: [{ color: { attribute: "color" }, size: { attribute: "size" } }],
      },
      settings: {
        // Tamanhos em pixels no zoom padrão (o padrão da v4 mede no espaço das posições e os nós ficavam enormes).
        itemSizesReference: "screen",
        autoRescaleContent: "nodes",
        labelRenderedSizeThreshold: 7,
        labelDensity: 0.6,
        labelGridCellSize: 90,
        hideEdgesOnMove: false,
        minCameraRatio: 0.08,
        maxCameraRatio: 4,
        stagePadding: 40,
        zoomDuration: 220,
        // O contêiner pode nascer sem altura (webview do app, troca de tela): sem isto o Sigma lança erro e o mapa fica preto.
        allowInvalidContainer: true,
      },
      nodeReducer: (key, computed, attrs) => {
        const h = highlight.current;
        const inFocus = !h.focus || h.focus.has(key);
        if (!inFocus) return { ...computed, color: COLORS.dim, label: "", labelVisibility: "hidden", backdropVisibility: "hidden" };
        if (!h.set) return attrs.kind === "THEME" ? { ...computed, labelVisibility: "visible" } : computed;
        // Pasta em foco fica na camada dela: subindo, a cápsula cobria o próprio nome.
        if (key === h.center) return attrs.kind === "THEME" ? { ...computed, labelVisibility: "visible", size: (computed.size ?? 6) * 1.25 } : { ...computed, labelVisibility: "visible", depth: "topNodes", size: (computed.size ?? 6) * 1.25 };
        // Vizinhos: tema e tópico com nome sempre; material só com zoom (senão os nomes se encavalam).
        if (h.set.has(key)) return { ...computed, labelVisibility: (computed.size ?? 0) >= 5 ? "visible" : "auto", depth: "topNodes" };
        return { ...computed, color: COLORS.dim, labelVisibility: "hidden", backdropVisibility: "hidden" };
      },
      edgeReducer: (key, computed, _attrs, _state, _gs, graph) => {
        const h = highlight.current;
        const [s, t] = graph.extremities(key);
        if (h.focus && (!h.focus.has(s) || !h.focus.has(t))) return { ...computed, visibility: "hidden" };
        if (!h.set || !h.center) return computed;
        if (s === h.center || t === h.center) return { ...computed, depth: "topEdges", size: (computed.size ?? 1) * 1.6 };
        return { ...computed, visibility: "hidden" };
      },
    });
    sigmaRef.current = renderer;

    const setHighlight = (center: string | null) => {
      highlight.current.center = center;
      highlight.current.set = center ? new Set([center, ...g.neighbors(center)]) : null;
      renderer.refresh({ skipIndexation: true });
    };
    renderer.on("clickNode", ({ node }) => propsRef.current.onNodeClick(node));
    // O Sigma só acerta o disco do nó (13 px no meio da cápsula): um toque em qualquer parte da cápsula abre a pasta.
    const capsuleAt = (x: number, y: number) => {
      for (const t of g.filterNodes((_n, a) => a.kind === "THEME")) {
        const d = renderer.getNodeDisplayData(t);
        if (!d || d.visibility === "hidden" || d.backdropVisibility === "hidden") continue;
        const c = renderer.framedGraphToViewport(d);
        const h = capsuleHalf(String(g.getNodeAttribute(t, "label") ?? ""));
        if (Math.abs(x - c.x) <= h.hw && Math.abs(y - c.y) <= h.hh) return t;
      }
      return null;
    };
    renderer.on("clickStage", ({ event }) => {
      const hit = capsuleAt(event.x, event.y);
      if (hit) propsRef.current.onNodeClick(hit);
      else propsRef.current.onPaneClick();
    });
    renderer.on("enterNode", ({ node }) => setHighlight(node));
    renderer.on("leaveNode", () => setHighlight(propsRef.current.selected && g.hasNode(propsRef.current.selected) ? propsRef.current.selected : null));

    const camera = renderer.getCamera();
    props.onReady({
      zoomIn: () => void camera.zoomIn({ duration: 220 }),
      zoomOut: () => void camera.zoomOut({ duration: 220 }),
      fit: () => frame(renderer, "all", { duration: 450 }),
    });
    // O Sigma só se redimensiona com a janela; aqui ele acompanha o próprio contêiner e enquadra quando ganha tamanho.
    let framed = false;
    const reduce = typeof window !== "undefined" && (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
    // Posições do layout (sem a arrumação, que depende do tamanho da tela).
    const base = new Map<string, Px>();
    g.forEachNode((n, a) => base.set(n, { x: a.x as number, y: a.y as number }));
    /** Arruma o grafo para a escala em que vai aparecer nesta tela: a escala depende da arrumação, então converge em poucas voltas. */
    const settle = () => {
      const free = freeArea(renderer);
      if (!free) return;
      arrange(g, base, { width: free.x1 - free.x0, height: free.y1 - free.y0 });
      renderer.refresh();
      if (g.order > ARRANGE_LIMIT) {
        // Grafo grande: fica o layout, mas sem cápsulas umas sobre as outras nem nós embaixo delas, na escala em que
        // ele abre (afastar muda um pouco a escala; três voltas bastam).
        for (let i = 0; i < 3; i++) {
          const state = fitCamera(renderer, g.nodes(), free);
          if (!state) break;
          pushOutOfCapsules(g, pixelsPerUnit(renderer, state));
          renderer.refresh();
        }
      }
    };
    const fitIfSized = () => {
      const { width, height } = renderer.getDimensions();
      if (!framed && width > 80 && height > 80) {
        framed = true;
        settle();
        frame(renderer, "all");
        if (!reduce) {
          // Entrada: a câmera chega de um pouco mais longe e os nós crescem do zero (redesign de 27/11).
          const target = camera.getState();
          camera.setState({ ...target, ratio: target.ratio * 1.35 });
          void camera.animate(target, { duration: 850, easing: "cubicOut" });
          const sizes: Record<string, { size: number }> = {};
          g.forEachNode((n, a) => {
            sizes[n] = { size: a.size as number };
            g.setNodeAttribute(n, "size", 0.01);
          });
          animateNodes(g, sizes, { duration: 750, easing: "cubicOut" });
        }
      }
    };
    fitIfSized();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
      renderer.resize();
      renderer.refresh();
      fitIfSized();
    }) : null;
    if (container.current) observer?.observe(container.current);
    setHighlight(props.selected && g.hasNode(props.selected) ? props.selected : null);

    // Sinapses: de tempos em tempos, um pulso de luz corre da pasta até um tópico ou material, no tom da pasta.
    // Com um item em foco, só das ligações dele. Canvas próprio por cima do Sigma; para com a aba escondida.
    let raf = 0;
    const pulseCanvas = pulsesRef.current;
    const pctx = pulseCanvas?.getContext("2d") ?? null;
    const tree = g.filterEdges((_e, a) => !a.related);
    const capsules = g.filterNodes((_n, a) => a.kind === "THEME").map((t) => [t, capsuleHalf(String(g.getNodeAttribute(t, "label") ?? ""))] as const);
    type Pulse = { edge: string; born: number; dur: number };
    let pulses: Pulse[] = [];
    let spawnAt = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!pulseCanvas || !pctx || document.hidden || !tree.length) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = pulseCanvas.clientWidth;
      const h = pulseCanvas.clientHeight;
      if (pulseCanvas.width !== Math.round(w * dpr) || pulseCanvas.height !== Math.round(h * dpr)) {
        pulseCanvas.width = Math.round(w * dpr);
        pulseCanvas.height = Math.round(h * dpr);
      }
      const hl = highlight.current;
      if (now > spawnAt && pulses.length < 14) {
        const pool = hl.center ? g.edges(hl.center).filter((e) => !g.getEdgeAttribute(e, "related")) : hl.focus ? tree.filter((e) => g.extremities(e).every((n) => hl.focus!.has(n))) : tree;
        if (pool.length) pulses.push({ edge: pool[Math.floor(Math.random() * pool.length)], born: now, dur: 900 + Math.random() * 700 });
        spawnAt = now + (hl.center ? 260 : 150) + Math.random() * 260;
      }
      pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      pctx.clearRect(0, 0, w, h);
      pulses = pulses.filter((p) => now - p.born < p.dur && g.hasEdge(p.edge));
      if (!pulses.length) return;
      // Os pulsos correm por baixo das cápsulas: o canvas fica por cima do Sigma, então recorta a área de cada uma
      // (antes um ponto de luz passava sobre o nome da pasta).
      pctx.save();
      pctx.beginPath();
      pctx.rect(0, 0, w, h);
      for (const [t, half] of capsules) {
        const d = renderer.getNodeDisplayData(t);
        if (!d || d.visibility === "hidden" || d.backdropVisibility === "hidden") continue;
        const c = renderer.framedGraphToViewport(d);
        const x = c.x - half.hw;
        const y = c.y - half.hh;
        if (typeof pctx.roundRect === "function") pctx.roundRect(x, y, half.hw * 2, half.hh * 2, Math.min(15, half.hh));
        else pctx.rect(x, y, half.hw * 2, half.hh * 2);
      }
      pctx.clip("evenodd");
      for (const p of pulses) {
        const [s, t] = g.extremities(p.edge);
        const ds = renderer.getNodeDisplayData(s);
        const dt = renderer.getNodeDisplayData(t);
        if (!ds || !dt) continue;
        const a = renderer.framedGraphToViewport(ds);
        const b = renderer.framedGraphToViewport(dt);
        const k = (now - p.born) / p.dur;
        const e = k * k * (3 - 2 * k);
        const x = a.x + (b.x - a.x) * e;
        const y = a.y + (b.y - a.y) * e;
        const back = Math.max(0, e - 0.16);
        const tx = a.x + (b.x - a.x) * back;
        const ty = a.y + (b.y - a.y) * back;
        const life = Math.sin(Math.PI * k);
        const tone = (g.getNodeAttribute(s, "tone") as string) ?? "#C7B7FA";
        const trail = pctx.createLinearGradient(tx, ty, x, y);
        trail.addColorStop(0, withAlpha(tone, 0));
        trail.addColorStop(1, withAlpha(tone, 0.55 * life));
        pctx.strokeStyle = trail;
        pctx.lineWidth = 1.6;
        pctx.lineCap = "round";
        pctx.beginPath();
        pctx.moveTo(tx, ty);
        pctx.lineTo(x, y);
        pctx.stroke();
        const glow = pctx.createRadialGradient(x, y, 0, x, y, 7);
        glow.addColorStop(0, `rgba(255,255,255,${0.85 * life})`);
        glow.addColorStop(0.35, withAlpha(tone, 0.45 * life));
        glow.addColorStop(1, withAlpha(tone, 0));
        pctx.fillStyle = glow;
        pctx.beginPath();
        pctx.arc(x, y, 7, 0, Math.PI * 2);
        pctx.fill();
      }
      pctx.restore();
    };
    if (!reduce) raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      renderer.kill();
      sigmaRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.graph, props.index, kindsKey]);

  // Seleção e foco vindos de fora (explorador, inspetor): realça e leva a câmera até o nó.
  useEffect(() => {
    const renderer = sigmaRef.current;
    if (!renderer) return;
    const g = renderer.getGraph();
    const center = props.selected && g.hasNode(props.selected) ? props.selected : null;
    highlight.current.center = center;
    highlight.current.set = center ? new Set([center, ...g.neighbors(center)]) : null;
    highlight.current.focus = props.focus;
    renderer.refresh({ skipIndexation: true });
  }, [props.selected, props.focus]);

  useEffect(() => {
    const renderer = sigmaRef.current;
    if (!renderer || !props.camera) return;
    const camera = renderer.getCamera();
    if (props.camera.target === "all") {
      frame(renderer, "all", { duration: 450 });
      return;
    }
    frame(renderer, [props.camera.target], { ratio: Math.min(camera.ratio, 0.6), duration: 450 });
  }, [props.camera?.seq]);

  return (
    <>
      <div ref={container} className="ksigma" aria-label="Mapa relacional" role="img" />
      <canvas ref={pulsesRef} className="kpulses" aria-hidden />
    </>
  );
}
