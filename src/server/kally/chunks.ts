/**
 * Divisão de textos longos em trechos e recuperação dos mais relevantes.
 * Usado pelos anexos e pelas páginas lidas na pesquisa, para não enviar
 * documentos enormes integralmente ao modelo.
 */

export type Chunk = { index: number; label: string; text: string };

const STOP_WORDS = new Set([
  "a", "as", "o", "os", "um", "uma", "uns", "umas", "de", "da", "do", "das", "dos", "em", "no", "na", "nos", "nas",
  "por", "para", "com", "sem", "que", "qual", "quais", "como", "porque", "sobre", "isso", "este", "esta", "esse", "essa",
  "me", "mim", "eu", "voce", "ele", "ela", "eles", "elas", "e", "ou", "mas", "ao", "aos", "ser", "ter", "faz", "fazer",
  "quero", "queria", "gostaria", "pode", "poderia", "favor", "texto", "post", "arquivo", "arquivos", "anexo", "anexos",
  "documento", "documentos", "analise", "analisar", "relacione", "relacionar", "produza", "escreva", "crie", "sua",
  "seu", "suas", "seus", "nao", "sim", "mais", "muito", "bem", "tem", "sao", "foi", "era", "isto", "aquilo", "entre",
  "the", "and", "for", "with", "from", "this", "that", "what", "about",
]);

export function normalizeText(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("pt-BR");
}

export function queryTerms(value: string, max = 14): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const raw of value.match(/[\p{L}\p{N}]{3,}/gu) ?? []) {
    const term = normalizeText(raw).slice(0, 40);
    if (STOP_WORDS.has(term) || seen.has(term)) continue;
    seen.add(term);
    terms.push(term);
    if (terms.length >= max) break;
  }
  return terms;
}

/** Divide seções (páginas, linhas, parágrafos) em trechos de tamanho próximo a `size`, sem cortar palavras. */
export function splitIntoChunks(sections: { label: string; text: string }[], size = 1_400): Chunk[] {
  const chunks: Chunk[] = [];
  for (const section of sections) {
    const paragraphs = section.text.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
    let current = "";
    // Título da seção em texto com títulos (Markdown): entra no rótulo e no começo de cada trecho dela. Sem isso, um dado
    // que só aparece no título ("Testes executados (…, porta 3002)") ficava num trecho sozinho e a busca não achava
    // (bateria da Tarefa 4, 27/11). PDFs e planilhas mantêm o rótulo de página e de linhas.
    let heading = "";
    const label = () => (heading && section.label === "texto" ? `seção «${heading.slice(0, 80)}»` : section.label);
    const flush = () => {
      const text = current.trim();
      if (text) chunks.push({ index: chunks.length, label: label(), text: heading && !text.startsWith(heading) ? `${heading}\n${text}` : text });
      current = "";
    };
    for (const raw of paragraphs) {
      // Título no começo do parágrafo: fecha o trecho anterior e vale para os próximos.
      const title = raw.match(/^#{1,6}\s+(.+)$/m);
      let paragraph = raw;
      if (title && raw.startsWith("#")) {
        flush();
        heading = title[1].replace(/[*_`]/g, "").trim();
        paragraph = raw.slice(raw.indexOf("\n") + 1 || raw.length).trim();
        if (!paragraph || paragraph === raw) continue;
      }
      if (paragraph.length > size) {
        flush();
        const words = paragraph.split(/\s+/);
        let piece = "";
        for (const word of words) {
          if (piece.length + word.length + 1 > size) {
            chunks.push({ index: chunks.length, label: section.label, text: piece.trim() });
            piece = "";
          }
          piece += `${word} `;
        }
        current = piece;
        continue;
      }
      if (current.length + paragraph.length + 2 > size) flush();
      current += `${paragraph}\n\n`;
    }
    flush();
  }
  return chunks;
}

export function scoreChunk(text: string, terms: string[]) {
  if (!terms.length) return 0;
  const haystack = normalizeText(text);
  let score = 0;
  let matched = 0;
  for (const term of terms) {
    let count = 0;
    let position = haystack.indexOf(term);
    while (position !== -1 && count < 6) {
      count += 1;
      position = haystack.indexOf(term, position + term.length);
    }
    if (count) {
      matched += 1;
      score += 1 + Math.log2(1 + count);
    }
  }
  // Trechos que cobrem mais termos diferentes valem mais que repetições de um só.
  return matched ? score + matched * 1.5 : 0;
}
