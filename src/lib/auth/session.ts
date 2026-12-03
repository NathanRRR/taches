import { cookies } from "next/headers";
import { getIronSession, type IronSession, type SessionOptions } from "iron-session";

export interface SessionData {
  authenticated?: boolean;
}

// SESSION_SECRET n'est pas validé au chargement : le build Next.js importe ce fichier sans .env.
// iron-session échoue au premier appel réel si le secret manque ou fait moins de 32 caractères.
// Pour déconnecter toutes les sessions (après un changement de mot de passe par exemple) : changer
// SESSION_SECRET.
export const sessionOptions: SessionOptions = {
  password: process.env.SESSION_SECRET ?? "",
  cookieName: "taches_session",
  cookieOptions: {
    secure: process.env.NODE_ENV === "production",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 30, // session longue : 30 jours
  },
};

export async function getSession(): Promise<IronSession<SessionData>> {
  return getIronSession<SessionData>(await cookies(), sessionOptions);
}
