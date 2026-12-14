import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { providerList, saveProvider } from "@/lib/provider-settings";
import { jsonError } from "@/lib/http";

export const runtime="nodejs";
const schema=z.object({provider:z.literal("openai-compatible").default("openai-compatible"),label:z.string().trim().min(2).max(120),baseUrl:z.string().url().max(500).default("https://api.openai.com/v1"),apiKey:z.string().min(12).max(4096),models:z.array(z.string().trim().min(1).max(160)).min(1).max(80),defaultModel:z.string().min(1).max(160),failoverPriority:z.number().int().min(1).max(1000).default(100)}).strict();
export async function GET(request:NextRequest){const user=await requireAdmin(request);if(isResponse(user))return user;try{return NextResponse.json({data:await providerList()},{headers:{"cache-control":"no-store"}})}catch{return jsonError("Provider settings are temporarily unavailable.",503,"service_unavailable")}}
export async function POST(request:NextRequest){const user=await requireAdmin(request);if(isResponse(user))return user;try{const body=schema.parse(await request.json());await saveProvider(body,user.userId);return NextResponse.json({ok:true,message:"Provider saved. Its credential is encrypted and will not be returned."},{status:201,headers:{"cache-control":"no-store"}})}catch(error){return jsonError(error instanceof Error?error.message:"Invalid provider configuration.",400,"invalid_request")}}
