import { POST_IMAGE_NAME } from "./uploads";

export type PostImageRef = { file: string; src: string; alt: string; ratio: number | null };

const IMAGE = /!\[([^\]]*)\]\((\/uploads\/posts\/[^)\s"#]+)\)/g;

/**
 * Imagens de um pensamento, na ordem do texto: só as guardadas no site (/uploads/posts/, nome gerado pelo upload),
 * sem repetir. ratio vem de mm-width/mm-height quando o editor salvou as dimensões.
 */
export function extractPostImages(content: string): PostImageRef[] {
  const seen = new Set<string>();
  const out: PostImageRef[] = [];
  for (const [, alt, href] of content.matchAll(IMAGE)) {
    const url = new URL(href, "https://minha-mente.invalid");
    const file = url.pathname.slice("/uploads/posts/".length);
    if (!POST_IMAGE_NAME.test(file) || seen.has(file)) continue;
    seen.add(file);
    const width = Number(url.searchParams.get("mm-width"));
    const height = Number(url.searchParams.get("mm-height"));
    out.push({ file, src: `/uploads/posts/${file}`, alt: alt.trim(), ratio: width > 0 && height > 0 ? width / height : null });
  }
  return out;
}
