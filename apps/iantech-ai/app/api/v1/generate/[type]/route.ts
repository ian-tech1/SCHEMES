import {NextRequest}from"next/server";import{handleGenerate}from"@/lib/generate-route";import{DOCUMENT_TYPES}from"@/lib/generation";import{jsonError}from"@/lib/http";
export const runtime="nodejs";export async function POST(request:NextRequest,{params}:{params:Promise<{type:string}>}){const{type}=await params;if(!(DOCUMENT_TYPES as readonly string[]).includes(type))return jsonError("Unsupported document type.",404,"not_found");return handleGenerate(request,type)}
export const maxDuration = 120;
