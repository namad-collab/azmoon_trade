import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
export async function POST(request:NextRequest,context:{params:Promise<{id:string}>}){
 const blocked=rejectCrossOriginMutation(request); if(blocked) return blocked;
 const user=await getCurrentUser();
 if(!user) return NextResponse.json({error:"ابتدا وارد حساب شوید."},{status:401});
 const {id}=await context.params;
 const challenge=await prisma.challenge.findUnique({where:{id}});
 const now=new Date();
 if(!challenge || !["PUBLISHED","RUNNING"].includes(challenge.status) || challenge.startsAt>now || challenge.endsAt<=now) return NextResponse.json({error:"این آزمون در حال حاضر قابل ثبت‌نام نیست."},{status:404});
 const existing=await prisma.challengeParticipant.findUnique({where:{challengeId_userId:{challengeId:id,userId:user.id}}});
 if(existing) return NextResponse.json({error:"قبلاً در این آزمون ثبت‌نام کرده‌اید."},{status:409});
 try {
  const result=await prisma.$transaction(async tx=>{
   const account=await tx.account.create({data:{userId:user.id,challengeId:id,mode:"EXAM",initialBalance:challenge.startingBalance,balance:challenge.startingBalance,equity:challenge.startingBalance,replaySymbol:challenge.symbol,replayTimeframe:challenge.allowedTimeframes[0],replayCursor:0}});
   const participant=await tx.challengeParticipant.create({data:{challengeId:id,userId:user.id,accountId:account.id,status:"ACTIVE"}});
   await tx.auditLog.create({data:{actorUserId:user.id,action:"CHALLENGE_JOINED",entityType:"Challenge",entityId:id}});
   return {account,participant};
  });
  return NextResponse.json({account:{id:result.account.id,mode:result.account.mode,status:result.account.status,initialBalance:result.account.initialBalance,balance:result.account.balance,equity:result.account.equity},participant:result.participant},{status:201});
 } catch {
  return NextResponse.json({error:"ثبت‌نام انجام نشد؛ ممکن است قبلاً در آزمون عضو شده باشید."},{status:409});
 }
}
