import "server-only";

import { ideasEnabledFor } from "@/lib/ideas-access";
import { NEW_IDEA_PATH } from "@/lib/ideas-path";
import { prisma } from "@/lib/prisma";

export const HOME_PATH = "/home";

/**
 * Where opening the app lands a signed-in user (`User.startPage`): Home, or
 * a new idea when they chose it and Ideas is on for them. Only for the app's
 * front door (`/`, which the installed app and sign-in open): links into the
 * app (`/home?q=`, `?pearl=`, a share's `/home?share=1`) go where they say.
 * A failed read is Home.
 */
export async function startPathFor(userId: string): Promise<string> {
  if (!ideasEnabledFor(userId)) return HOME_PATH;
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { startPage: true },
    });
    return user?.startPage === "NEW_IDEA" ? NEW_IDEA_PATH : HOME_PATH;
  } catch (err) {
    console.error("[start-page] read failed, opening Home:", err);
    return HOME_PATH;
  }
}
