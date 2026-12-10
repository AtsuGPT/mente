import { listLibraryImages } from "@/server/library";
import { envAccess, json, type EnvContext } from "../../../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Biblioteca da Kally: imagens dos pensamentos que esta pessoa pode ler (mesmo escopo do feed). */
export async function GET(_request: Request, context: EnvContext) {
  const access = await envAccess(context);
  if (access instanceof Response) return access;
  return json({ images: await listLibraryImages(access.scope) });
}

export { preflight as OPTIONS } from "../../../../_lib/http";
