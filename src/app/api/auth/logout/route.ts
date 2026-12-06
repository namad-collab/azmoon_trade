import { rejectCrossOriginMutation } from "@/lib/request-security";
import { NextRequest, NextResponse } from "next/server";
import { clearSession } from "@/lib/auth";
export async function POST(request: NextRequest) { const blocked=rejectCrossOriginMutation(request); if(blocked) return blocked; await clearSession(); return NextResponse.json({success:true}); }
