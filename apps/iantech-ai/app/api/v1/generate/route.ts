import { NextRequest } from "next/server";import{handleGenerate}from"@/lib/generate-route";export const runtime="nodejs";export async function POST(request:NextRequest){return handleGenerate(request)}
export const maxDuration = 120;
