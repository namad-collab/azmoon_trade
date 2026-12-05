import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
const COOKIE_NAME = "azmoon_session";
function secret() {
  const value = process.env.JWT_SECRET;
  if (!value || value.length < 32) throw new Error("JWT_SECRET must be at least 32 characters.");
  return new TextEncoder().encode(value);
}
export async function createSession(userId: string) {
  const token = await new SignJWT({ sub: userId }).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuer("azmoon-trade").setAudience("azmoon-trade-web").setIssuedAt().setExpirationTime("7d").sign(secret());
  const jar = await cookies();
  jar.set(COOKIE_NAME, token, { httpOnly:true, secure:process.env.NODE_ENV === "production", sameSite:"lax", path:"/", maxAge:604800 });
}
export async function clearSession() {
  const jar = await cookies();
  jar.set(COOKIE_NAME, "", { httpOnly:true, path:"/", maxAge:0 });
}
export async function getCurrentUser() {
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { issuer: "azmoon-trade", audience: "azmoon-trade-web", algorithms: ["HS256"] });
    if (typeof payload.sub !== "string") return null;
    return await prisma.user.findUnique({ where:{id:payload.sub}, select:{id:true,email:true,displayName:true,role:true,organizerApprovedAt:true} });
  } catch { return null; }
}
