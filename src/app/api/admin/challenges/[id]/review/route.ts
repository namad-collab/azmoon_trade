import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest,NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
const schema=z.object({decision:z.enum(["approve","reject"])});
export async function POST(request:NextRequest,context:{params:Promise<{id:string}>}){
 const blocked=rejectCrossOriginMutation(request); if(blocked) return blocked;
 const user=await getCurrentUser();
 if(!user || user.role!=="ADMIN") return NextResponse.json({error:"دسترسی مدیر لازم است."},{status:403});
 const {id}=await context.params;
 const parsed=schema.safeParse(await request.json().catch(()=>null));
 if(!parsed.success) return NextResponse.json({error:"تصمیم نامعتبر است."},{status:400});
 const existing=await prisma.challenge.findUnique({where:{id},select:{id:true,status:true}});
 if(!existing || existing.status!=="PENDING_REVIEW") return NextResponse.json({error:"آزمون در صف بررسی وجود ندارد."},{status:404});
 const challenge=await prisma.$transaction(async tx=>{
  const updated=await tx.challenge.update({where:{id},data:{status:parsed.data.decision==="approve"?"PUBLISHED":"REJECTED",reviewedById:user.id}});
  await tx.auditLog.create({data:{actorUserId:user.id,action:parsed.data.decision==="approve"?"CHALLENGE_APPROVED":"CHALLENGE_REJECTED",entityType:"Challenge",entityId:id}});
  return updated;
 });
 return NextResponse.json({challenge});
}
