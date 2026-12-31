import { db } from "./live";
import { CHANNEL, type Channel } from "./types";

/** The signed-in manager and the channels they can see, or null for anyone else. */
export async function whoAmI() {
  const { data: { session } } = await db().auth.getSession();
  if (!session) return null;
  const [{ data: team }, { data: admin }, { data: channels }] = await Promise.all([
    db().rpc("my_franchise"), db().rpc("is_admin"), db().from("chat_channels").select(CHANNEL).order("position").order("id", { ascending: false }),
  ]);
  return team && channels?.length ? { me: session.user.id, team: team as number, admin: !!admin, channels: channels as Channel[] } : null;
}
