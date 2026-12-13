import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isResponse, requireAdmin } from "@/lib/auth";
import { revokeApiKey } from "@/lib/key-service";
import { jsonError } from "@/lib/http";

export const runtime="nodejs";
const paramsSchema=z.object({id:z.string().uuid()});
export async function DELETE(request:NextRequest,{params}:{params:Promise<{id:string}>}){const user=await requireAdmin(request);if(isResponse(user))return user;try{const {id}=paramsSchema.parse(await params);await revokeApiKey(id,user.userId);return NextResponse.json({ok:true})}catch(error){return jsonError(error instanceof Error?error.message:"Key revocation failed.",400,"invalid_request")}}
