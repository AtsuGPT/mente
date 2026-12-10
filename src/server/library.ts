import "server-only";
import { db } from "@/lib/db";
import { extractPostImages, type PostImageRef } from "@/lib/post-images";
import { publiclyVisible, scopeFilter } from "./categories";
import type { Scope } from "./scope";

export type LibraryImage = PostImageRef & { post: { title: string; slug: string } };

/**
 * Imagens da biblioteca da Kally: as que aparecem nos pensamentos que esta pessoa pode ler (o mesmo filtro do feed),
 * dos mais recentes para os mais antigos. Os anexos das conversas não ficam guardados, então não entram.
 */
export async function listLibraryImages(scope: Scope, limit = 120): Promise<LibraryImage[]> {
  const posts = await db.post.findMany({
    where: { ...publiclyVisible(), ...scopeFilter(scope), content: { contains: "/uploads/posts/" } },
    select: { title: true, slug: true, content: true },
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    take: 300,
  });
  const images: LibraryImage[] = [];
  const seen = new Set<string>();
  for (const post of posts) {
    for (const image of extractPostImages(post.content)) {
      if (seen.has(image.file)) continue;
      seen.add(image.file);
      images.push({ ...image, post: { title: post.title, slug: post.slug } });
      if (images.length >= limit) return images;
    }
  }
  return images;
}
