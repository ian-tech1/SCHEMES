import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { authenticateApiKey, recordUsage } from "@/lib/api-auth";
import { GenerationInputSchema, generateDocument } from "@/lib/generation";
import { execute } from "@/lib/db";
import { estimateCostUsd } from "@/lib/usage";
import { errorStatus, jsonError } from "@/lib/http";
import type { NextRequest } from "next/server";

export async function handleGenerate(request: NextRequest, forcedType?: string) {
  const key=await authenticateApiKey(request,"generate:documents");if(key instanceof Response)return key;
  try {
    const text=await request.text();
    if(Buffer.byteLength(text,"utf8")>128_000)return jsonError("Request body is too large.",413,"request_too_large");
    const raw=JSON.parse(text) as Record<string,unknown>;
    if(Array.isArray(raw.collectionIds)&&raw.collectionIds.length&&!key.permissions.includes("knowledge:search")&&!key.permissions.includes("*"))return jsonError("This key is not permitted to retrieve knowledge collections.",403,"permission_denied");
    const parsed=GenerationInputSchema.safeParse(forcedType?{...raw,type:forcedType}:raw);
    if(!parsed.success)return jsonError(parsed.error.issues.map(issue=>`${issue.path.join(".")||"body"}: ${issue.message}`).join("; ").slice(0,500),400,"invalid_request");
    const validated=parsed.data;
    const result=await generateDocument(validated);
    const id=randomUUID();
    await execute("INSERT INTO generated_documents (id,title,document_type,document_json,provider,model,api_key_id,created_by) VALUES (?,?,?,?,?,?,?,?)",[id,result.document.title,validated.type,JSON.stringify(result.document),result.provider,result.model,key.id,key.createdBy]);
    const cost=estimateCostUsd(result.model,result.usage.promptTokens,result.usage.completionTokens);
    await recordUsage({requestId:key.requestId,keyId:key.id,userId:key.createdBy,provider:result.provider,model:result.model,endpoint:forcedType?`/api/v1/generate/${forcedType}`:"/api/v1/generate",promptTokens:result.usage.promptTokens,completionTokens:result.usage.completionTokens,estimatedCostUsd:cost,success:true});
    return NextResponse.json({id,object:"document",created:Math.floor(Date.now()/1000),...result.document,provider:result.provider,model:result.model,usage:{...result.usage,estimatedCostUsd:cost}},{status:201,headers:{"cache-control":"no-store","x-request-id":key.requestId}});
  } catch(error) {
    const status=errorStatus(error);
    const code=status>=500?"generation_failed":"invalid_request";
    try{await recordUsage({requestId:key.requestId,keyId:key.id,userId:key.createdBy,endpoint:forcedType?`/api/v1/generate/${forcedType}`:"/api/v1/generate",success:false,errorCode:code});}catch{/* Retain caller-facing error. */}
    return jsonError(error instanceof Error?error.message:"Generation failed.",status,code,{"x-request-id":key.requestId});
  }
}
