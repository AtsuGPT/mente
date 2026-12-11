import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
  // Caixas dos artefatos (iframe srcdoc): esta regra da página do app vale também quando o artefato tenta navegar a
  // própria caixa para outro site (location.href = ...), o único jeito de mandar dados para fora que a CSP da caixa
  // não fecha (bateria de ataques de 15/11). O app só usa iframes srcdoc; nenhum precisa de outro endereço.
  // Só diretivas que não mudam o que a página roda: as caixas dos artefatos (iframe srcdoc) herdam esta política, então
  // um script-src aqui quebraria os artefatos e os diagramas, que dependem de scripts inline e dos CDNs.
  { key: "Content-Security-Policy", value: "frame-src 'self' data: blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'" },
  // HTTPS sempre (o navegador ignora este cabeçalho em http, então o desenvolvimento local não muda).
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

/**
 * A interface principal é o app web (Expo) exportado em public/ por "npm run export:web"
 * (em mobile/). É uma SPA: "/" e as rotas do app (/feed, /post/…) entregam public/index.html
 * e o roteador do app decide a tela. O Next continua servindo /api, /uploads e /convite.
 */
const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  // Produção no PC do projeto (minha-mente-servicos/publicar.ps1): cada publicação compila numa pasta própria
  // (NEXT_DIST_DIR=.next-a ou .next-b) enquanto o site atual continua no ar; depois só troca e reinicia.
  // Sem a variável, o padrão de sempre (.next), que é o que o "next dev" e o Docker usam.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Sem compressão no Node: ela pode segurar os pedaços do streaming da Kally (text/event-stream) em vez de
  // mandá-los na hora. Quem comprime para fora é o proxy (Cloudflare), que respeita o streaming.
  compress: false,
  allowedDevOrigins: ["minhamente.space", "192.168.1.105", "192.168.1.108"],
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // A página do app muda a cada exportação; os arquivos em /_expo têm hash no nome.
      { source: "/", headers: [{ key: "Cache-Control", value: "no-cache" }] },
      // As rotas do app (/feed, /post/…) entregam a mesma página: sempre revalidada, para quem
      // voltou ao site depois de uma exportação nunca ficar com a versão anterior.
      { source: "/((?!_expo/|assets/|api/|uploads/).*)", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    ];
  },
  // A query string é repassada automaticamente ao destino dos redirecionamentos.
  async redirects() {
    return [
      // Endereço antigo do app web (minhamente.space/app e subrotas).
      { source: "/app", destination: "/", permanent: true },
      { source: "/app/:path*", destination: "/:path*", permanent: true },
      // Endereços da primeira versão do site que não existem no app.
      { source: "/pensamento/:slug", destination: "/post/:slug", permanent: true },
      { source: "/pensamentos", destination: "/feed", permanent: true },
      { source: "/arquivo", destination: "/feed", permanent: true },
      { source: "/conversar", destination: "/perguntar", permanent: true },
      { source: "/entrar", destination: "/login", permanent: true },
      { source: "/admin", destination: "/", permanent: true },
      { source: "/admin/:path*", destination: "/", permanent: true },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [],
      // Sem página em "/": entrega o app.
      afterFiles: [{ source: "/", destination: "/index.html" }],
      // Rotas do app, só quando nenhuma página, rota ou arquivo do Next corresponde.
      // /api, /_next, /uploads, /_expo e /assets ficam de fora para que um endereço inexistente dê 404 de verdade
      // (um .js do app respondido com a página fica guardado no navegador e deixa a tela preta).
      fallback: [{ source: "/:path((?!(?:api|_next|uploads|_expo|assets)(?:/|$)).+)", destination: "/index.html" }],
    };
  },
};

export default nextConfig;
