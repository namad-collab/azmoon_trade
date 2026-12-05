import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest,NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
const schema=z.object({riskTimeZone:z.string().trim().min(1).max(100).default("UTC").refine(value=>{try{new Intl.DateTimeFormat("en-US",{timeZone:value});return true;}catch{return false;}},{message:"منطقه زمانی معتبر نیست."}),title:z.string().trim().min(4).max(100),description:z.string().max(2000).default(""),symbol:z.string().trim().min(3).max(20),allowedTimeframes:z.array(z.enum(["M1","M5","M15","M30","H1","H4","D1"])).min(1),startingBalance:z.number().positive().max(100000000),maxOpenPositions:z.number().int().positive().nullable(),startsAt:z.string().datetime(),endsAt:z.string().datetime(),profitTargetPct:z.number().positive().max(1000),dailyLossLimitPct:z.number().positive().max(100),totalLossLimitPct:z.number().positive().max(100),floatingRiskLimitPct:z.number().positive().max(100).nullable().optional(),hideSymbol:z.boolean().default(false),hideTimeframe:z.boolean().default(false),hidePriceScale:z.boolean().default(false)}).refine(v=>new Date(v.endsAt)>new Date(v.startsAt),{message:"زمان پایان باید بعد از زمان شروع باشد."});
export async function GET(){
 const challenges=await prisma.challenge.findMany({where:{status:{in:["PUBLISHED","RUNNING"]},endsAt:{gt:new Date()}},select:{id:true,title:true,description:true,startingBalance:true,maxOpenPositions:true,startsAt:true,endsAt:true,profitTargetPct:true,dailyLossLimitPct:true,totalLossLimitPct:true,createdAt:true},orderBy:{startsAt:"asc"},take:100});
 return NextResponse.json({challenges});
}
export async function POST(request:NextRequest){
 const blocked=rejectCrossOriginMutation(request); if(blocked) return blocked;
 const user=await getCurrentUser();
 if(!user) return NextResponse.json({error:"ابتدا وارد حساب شوید."},{status:401});
 if(user.role!=="ADMIN" && !(user.role==="ORGANIZER" && user.organizerApprovedAt)) return NextResponse.json({error:"برای ایجاد آزمون باید برگزارکننده تأییدشده باشید."},{status:403});
 const parsed=schema.safeParse(await request.json().catch(()=>null));
 if(!parsed.success) return NextResponse.json({error:"اطلاعات آزمون نامعتبر است.",details:parsed.error.flatten()},{status:400});
 const v=parsed.data;
 const challenge=await prisma.challenge.create({data:{createdById:user.id,riskTimeZone:v.riskTimeZone,title:v.title,description:v.description,symbol:v.symbol,allowedTimeframes:v.allowedTimeframes,startingBalance:v.startingBalance,maxOpenPositions:v.maxOpenPositions,startsAt:new Date(v.startsAt),endsAt:new Date(v.endsAt),profitTargetPct:v.profitTargetPct,dailyLossLimitPct:v.dailyLossLimitPct,totalLossLimitPct:v.totalLossLimitPct,floatingRiskLimitPct:v.floatingRiskLimitPct??null,hideSymbol:v.hideSymbol,hideTimeframe:v.hideTimeframe,hidePriceScale:v.hidePriceScale,status:user.role==="ADMIN"?"PUBLISHED":"PENDING_REVIEW",rulesSnapshot:v}});
 return NextResponse.json({challenge},{status:201});
}
