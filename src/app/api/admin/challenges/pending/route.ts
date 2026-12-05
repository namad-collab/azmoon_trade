import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
export async function GET(){
 const admin=await getCurrentUser();
 if(!admin || admin.role!=="ADMIN") return NextResponse.json({error:"دسترسی مدیر لازم است."},{status:403});
 const challenges=await prisma.challenge.findMany({where:{status:"PENDING_REVIEW"},include:{creator:{select:{id:true,email:true,displayName:true}}},orderBy:{createdAt:"asc"}});
 return NextResponse.json({challenges});
}
