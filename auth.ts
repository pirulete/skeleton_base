import NextAuth, { type NextAuthConfig } from "next-auth";
import { skipCSRFCheck } from "@auth/core";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { users, sessions } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { randomUUID } from "crypto";
import { emailSchema } from "@/lib/auth/schemas";

if (!process.env.NEXTAUTH_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error("NEXTAUTH_SECRET environment variable is required. Set it in Vercel project settings.")
  }
  // Development: generate a random ephemeral secret so the server can start
  // without requiring every dev to configure NEXTAUTH_SECRET in .env.local
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  process.env.NEXTAUTH_SECRET = require('crypto').randomBytes(32).toString('hex')
}

export const runtime = "nodejs";

const credentialsSchema = z.object({
  email: emailSchema,
  password: z.string().min(6),
});

// Función separada que importa dinámicamente módulos que necesitan Node.js
async function validateCredentials(email: string, password: string) {
  try {
    const normalizedEmail = email.toLowerCase();
    console.log("[auth] Validando credenciales para:", normalizedEmail);

    const user = await db.query.users.findFirst({
      where: eq(users.email, normalizedEmail),
    });

    if (!user) {
      return null;
    }

    // P1 (fix): el authorize es el punto único de verdad del login. Un usuario
    // LOCKED no debe poder autenticarse por credenciales (el route /api/auth/signin
    // lo bloqueaba antes; ahora también se bloquea aquí).
    if (user.status === 'LOCKED') {
      return null;
    }

    const passwordsMatch = await bcrypt.compare(password, user.passwordHash);

    if (!passwordsMatch) {
      console.log("[auth] Contraseña no coincide para:", normalizedEmail);
      return null;
    }

    const sessionToken = randomUUID();
    const SESSION_TIMEOUT = 15 * 60 * 1000;
    const expiresAt = new Date(Date.now() + SESSION_TIMEOUT);

    await db.insert(sessions).values({
      userId: user.id,
      token: sessionToken,
      expiresAt: expiresAt,
    });

    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName || "",
      lastName: user.lastName || "",
      phone: user.phone || "",
      status: user.status,
      role: user.role,
      sessionToken: sessionToken,
    };
  } catch {
    return null;
  }
}

// Función para obtener usuario actualizado por ID
async function getUserById(id: string) {
  try {
    const user = await db.query.users.findFirst({
      where: eq(users.id, id),
    });

    if (!user) {
      return null;
    }

    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName || "",
      lastName: user.lastName || "",
      phone: user.phone || "",
      status: user.status,
      role: user.role,
    };
  } catch (error) {
    console.error("[auth] Error obteniendo usuario por ID:", error);
    return null;
  }
}

export const authConfig = {
  providers: [
    Credentials({
      async authorize(credentials) {
        console.log("[auth] Auth authorize called with credentials:", {
          email: credentials?.email,
          hasPassword: !!credentials?.password
        });
        const parsedCredentials = credentialsSchema.safeParse(credentials);

        if (!parsedCredentials.success) {
          console.log("[auth] Credenciales no válidas según schema:", parsedCredentials.error);
          return null;
        }

        const { email, password } = parsedCredentials.data;

        const user = await validateCredentials(email, password);

        if (user) {
          console.log("[auth] Usuario encontrado y autenticado:", user.email, "status:", user.status);
        } else {
          console.log("[auth] Usuario no encontrado o contraseña incorrecta para:", email);
        }

        return user;
      },
    }),
  ],
  secret: process.env.NEXTAUTH_SECRET,
  session: {
    strategy: "jwt",
    maxAge: 15 * 60, // 15 minutos (Sliding Session)
  },
  trustHost: true,
  // CSRF check: Solo desactivar en desarrollo
  skipCSRFCheck: (process.env.NODE_ENV === "development" ? skipCSRFCheck : undefined) as any,
  callbacks: {
    async jwt({ token, user }) {
      // Si es un login inicial, usar los datos del user
      if (user) {
        token.id = user.id;
        token.email = user.email;
        token.firstName = user.firstName;
        token.lastName = user.lastName;
        token.status = user.status;
        token.role = user.role;
        // @ts-expect-error - sessionToken added to JWT for session management, not in base type
        token.sessionToken = user.sessionToken;
        return token;
      }

      // Si ya hay un token, intentar obtener datos frescos desde la BD.
      if (token?.id) {
        const freshUser = await getUserById(token.id as string);
        if (freshUser) {
          token.email = freshUser.email;
          token.firstName = freshUser.firstName;
          token.lastName = freshUser.lastName;
          token.status = freshUser.status;
          token.role = freshUser.role;
        }

        // Validate session token dynamically
        if (token.sessionToken) {
           const activeSession = await db.query.sessions.findFirst({
             where: eq(sessions.token, token.sessionToken as string)
           });

           if (!activeSession) {
             return null; // Kill JWT Session immediately
           }

           // Sliding Session Logic: Update last activity AND extend expiresAt
           const SESSION_TIMEOUT = 15 * 60 * 1000; // 15 min
           const newExpiresAt = new Date(Date.now() + SESSION_TIMEOUT);

           await db.update(sessions)
             .set({
               lastActivityAt: new Date(),
               expiresAt: newExpiresAt
             })
             .where(eq(sessions.token, token.sessionToken as string));
        }
      }

      return token;
    },
    async session({ session, token }) {
      if (!session.user) return session;

      session.user.id = token.id as string;
      session.user.email = token.email as string;
      session.user.firstName = token.firstName as string;
      session.user.lastName = token.lastName as string;
      session.user.status = token.status as string;
      session.user.role = token.role as string;

      return session;
    },
  },
  pages: {
    signIn: "/login",
  },
} satisfies NextAuthConfig;

export const { handlers, auth, signIn, signOut } = NextAuth(authConfig);
