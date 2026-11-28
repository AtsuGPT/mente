import { emptyProfile, getProfile, saveProfile } from "@/server/kally/profile";
import { json, readJson, requireUser } from "../../_lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** "Como a Kally te conhece": o perfil da própria pessoa (só ela lê e edita). */
export async function GET() {
  const userId = await requireUser();
  if (userId instanceof Response) return userId;
  return json({ profile: (await getProfile(userId)) ?? emptyProfile() });
}

export async function PUT(request: Request) {
  const userId = await requireUser();
  if (userId instanceof Response) return userId;
  const body = await readJson(request);
  if (body instanceof Response) return body;
  return json({ profile: await saveProfile(userId, body) });
}

export { preflight as OPTIONS } from "../../_lib/http";
