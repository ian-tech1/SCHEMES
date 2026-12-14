import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { createApiKey, listApiKeys } from "@/lib/key-service";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
const schema = z.object({ name:z.string().trim().min(2).max(120), permissions:z.array(z.enum(["chat:completions","generate:documents","models:read","usage:read","knowledge:search","embeddings:create","images:generate"])).min(1), requestsPerDay:z.number().int().min(1).max(100000).default(1000), tokensPerMonth:z.number().int().min(1).max(1000000000).default(1000000), expiresAt:z.string().datetime().optional() }).strict();
export async function GET(request:NextRequest){const user=await requireAdmin(request);if(isResponse(user))return user;try{return NextResponse.json({data:await listApiKeys()},{headers:{"cache-control":"no-store"}})}catch{return jsonError("API keys are temporarily unavailable.",503,"service_unavailable")}}
export async function POST(request:NextRequest){const user=await requireAdmin(request);if(isResponse(user))return user;try{const body=schema.parse(await request.json());const created=await createApiKey({...body,actor:user.userId});return NextResponse.json({data:created,warning:"Copy this secret now. It will not be shown again."},{status:201,headers:{"cache-control":"no-store"}})}catch(error){return jsonError(error instanceof Error?error.message:"Invalid API key request.",400,"invalid_request")}}
