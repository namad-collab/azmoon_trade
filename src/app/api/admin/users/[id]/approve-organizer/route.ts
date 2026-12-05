import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
export async function POST(request:NextRequest,context:{params:Promise<{id:string}>}){
 const blocked=rejectCrossOriginMutation(request); if(blocked) return blocked;
 const admin=await getCurrentUser();
 if(!admin || admin.role!=="ADMIN") return NextResponse.json({error:"دسترسی مدیر لازم است."},{status:403});
 const {id}=await context.params;
 const target=await prisma.user.findUnique({where:{id},select:{id:true,role:true}});
 if(!target || target.role!=="ORGANIZER") return NextResponse.json({error:"درخواست برگزارکننده یافت نشد."},{status:404});
 const updated=await prisma.$transaction(async tx=>{
  const user=await tx.user.update({where:{id},data:{organizerApprovedAt:new Date()},select:{id:true,email:true,displayName:true,role:true,organizerApprovedAt:true}});
  await tx.auditLog.create({data:{actorUserId:admin.id,action:"ORGANIZER_APPROVED",entityType:"User",entityId:id}});
  return user;
 });
 return NextResponse.json({user:updated});
}
