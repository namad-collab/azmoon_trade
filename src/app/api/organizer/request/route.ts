import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
export async function POST(request:NextRequest){
 const blocked=rejectCrossOriginMutation(request); if(blocked) return blocked;
 const user=await getCurrentUser();
 if(!user) return NextResponse.json({error:"ابتدا وارد حساب شوید."},{status:401});
 if(user.role!=="USER") return NextResponse.json({error:"درخواست ارتقا برای این حساب قابل ثبت نیست."},{status:409});
 await prisma.$transaction(async tx=>{
  await tx.user.update({where:{id:user.id},data:{role:"ORGANIZER"}});
  await tx.auditLog.create({data:{actorUserId:user.id,action:"ORGANIZER_ROLE_REQUESTED",entityType:"User",entityId:user.id}});
 });
 return NextResponse.json({status:"PENDING_REVIEW",message:"درخواست برگزارکنندگی برای بررسی مدیر ثبت شد."},{status:202});
}
