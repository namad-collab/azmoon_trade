import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest,NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createSession } from "@/lib/auth";
const schema=z.object({email:z.string().email(),password:z.string().min(1).max(128)});
export async function POST(request:NextRequest) {
 const blocked=rejectCrossOriginMutation(request); if(blocked) return blocked;
 const parsed=schema.safeParse(await request.json().catch(()=>null));
 if(!parsed.success) return NextResponse.json({error:"ایمیل یا رمز عبور نامعتبر است."},{status:400});
 const user=await prisma.user.findUnique({where:{email:parsed.data.email.toLowerCase()}});
 if(!user || !(await bcrypt.compare(parsed.data.password,user.passwordHash))) return NextResponse.json({error:"ایمیل یا رمز عبور اشتباه است."},{status:401});
 await createSession(user.id);
 return NextResponse.json({user:{id:user.id,email:user.email,displayName:user.displayName,role:user.role}});
}
