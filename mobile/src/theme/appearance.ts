import * as SecureStore from "expo-secure-store";
import { DevSettings, Platform } from "react-native";

/**
 * Aparência escolhida pela pessoa (Conta → Aparência, redesign "aparência 4" de 10/12/2026): fundo, cor de destaque,
 * fonte de leitura, tamanho do texto e as luzes do feed. Fica neste aparelho e é lida de forma síncrona antes dos
 * tokens (tokens.ts monta as cores a partir dela), porque os estilos do app são criados uma vez, ao carregar os
 * módulos. Por isso trocar a aparência recarrega o app: é o único jeito de todos os StyleSheet.create pegarem as cores
 * novas sem reescrever as 68 telas. Não importa tokens.ts (evita o ciclo).
 */

export type ThemeName = "noite" | "grafite";
export type AccentName = "violeta" | "orquidea" | "cobre" | "indigo";
export type ReadingFont = "serif" | "sans" | "facil";
export type FeedBackground = "vivas" | "paradas" | "nada";

export type Appearance = { theme: ThemeName; accent: AccentName; font: ReadingFont; textScale: number; background: FeedBackground };

export const DEFAULT_APPEARANCE: Appearance = { theme: "noite", accent: "violeta", font: "serif", textScale: 1, background: "vivas" };

/** Tamanhos de texto oferecidos (somam-se ao tamanho escolhido no sistema). */
export const TEXT_SCALES = [0.9, 1, 1.1, 1.2] as const;

const KEY = "mente.aparencia";
const THEMES: ThemeName[] = ["noite", "grafite"];
const ACCENTS: AccentName[] = ["violeta", "orquidea", "cobre", "indigo"];
const FONTS: ReadingFont[] = ["serif", "sans", "facil"];
const BACKGROUNDS: FeedBackground[] = ["vivas", "paradas", "nada"];

function pick<T extends string>(value: unknown, allowed: T[], fallback: T): T {
  return typeof value === "string" && (allowed as string[]).includes(value) ? (value as T) : fallback;
}

/** Valida o que veio do armazenamento: qualquer valor estranho volta ao padrão (nunca quebra a abertura do app). */
export function parseAppearance(raw: string | null): Appearance {
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object") data = parsed as Record<string, unknown>;
  } catch {
    // JSON corrompido: fica o padrão.
  }
  const scale = Number(data.textScale);
  return {
    theme: pick(data.theme, THEMES, DEFAULT_APPEARANCE.theme),
    accent: pick(data.accent, ACCENTS, DEFAULT_APPEARANCE.accent),
    font: pick(data.font, FONTS, DEFAULT_APPEARANCE.font),
    textScale: (TEXT_SCALES as readonly number[]).includes(scale) ? scale : DEFAULT_APPEARANCE.textScale,
    background: pick(data.background, BACKGROUNDS, DEFAULT_APPEARANCE.background),
  };
}

function readRaw(): string | null {
  try {
    if (Platform.OS === "web") return globalThis.localStorage?.getItem(KEY) ?? null;
    return SecureStore.getItem(KEY);
  } catch {
    return null;
  }
}

/** A aparência com que o app abriu (fixa até recarregar). */
export const appearance: Appearance = parseAppearance(readRaw());

/** Grava a escolha e recarrega o app para aplicá-la. */
export async function applyAppearance(next: Appearance): Promise<void> {
  const value = JSON.stringify(next);
  if (Platform.OS === "web") {
    try {
      globalThis.localStorage?.setItem(KEY, value);
    } catch {
      // Sem armazenamento (aba anônima bloqueada): a troca vale só até fechar.
    }
    globalThis.location?.reload();
    return;
  }
  await SecureStore.setItemAsync(KEY, value);
  try {
    const Updates = await import("expo-updates");
    await Updates.reloadAsync();
  } catch {
    // Expo Go / desenvolvimento: o recarregamento do próprio bundler.
    DevSettings.reload();
  }
}
