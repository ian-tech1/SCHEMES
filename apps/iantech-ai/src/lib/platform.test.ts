import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { execute, rows } from "@/lib/db";
import { createApiKey, revokeApiKey, listApiKeys } from "@/lib/key-service";
import { authenticateApiKey, recordUsage } from "@/lib/api-auth";
import { saveProvider, removeProvider } from "@/lib/provider-settings";
import { generateDocument, GenerationInputSchema } from "@/lib/generation";
import { retrieveRelevantChunks } from "@/lib/knowledge-search";
import { createAppSession } from "@/lib/auth";
import { NextRequest } from "next/server";
import { POST as uploadKnowledge } from "../../app/api/admin/knowledge/documents/route";
import { POST as chatCompletions } from "../../app/api/v1/chat/completions/route";

process.env.AI_APP_SECRET ||= "a".repeat(64);

const userId = `test-${randomUUID()}`;
const providerLabel = `test-provider-${randomUUID()}`;
let providerId: number | undefined;
let collectionId: string | undefined;
const originalFetch = global.fetch;

describe("IAN TECH AI platform workflows", () => {
  beforeAll(async () => {
    await execute("INSERT INTO app_users (user_id,email,display_name,role) VALUES (?,?,?,?)", [userId, "test@example.invalid", "Test Admin", "admin"]);
  });
  afterAll(async () => {
    global.fetch = originalFetch;
    if (providerId) await removeProvider(providerId, userId).catch(() => undefined);
    if (collectionId) await execute("DELETE FROM knowledge_collections WHERE id=?", [collectionId]).catch(() => undefined);
    await execute("DELETE FROM conversations WHERE api_key_id IN (SELECT id FROM api_keys WHERE created_by=?)", [userId]).catch(() => undefined);
    await execute("DELETE FROM usage_events WHERE api_key_id IN (SELECT id FROM api_keys WHERE created_by=?)", [userId]).catch(() => undefined);
    await execute("DELETE FROM api_keys WHERE created_by=?", [userId]).catch(() => undefined);
    await execute("DELETE FROM app_users WHERE user_id=?", [userId]).catch(() => undefined);
  });

  it("issues a once-shown prefixed key, verifies scopes and enforces revocation", async () => {
    const created = await createApiKey({ name:"integration test", permissions:["models:read"], requestsPerDay:1, tokensPerMonth:100, actor:userId });
    expect(created.secret).toMatch(/^ITAI_/);
    const listed = await listApiKeys();
    expect(JSON.stringify(listed)).not.toContain(created.secret);
    const request = () => new Request("https://app.invalid/api/v1/models", { headers:{ authorization:`Bearer ${created.secret}` } });
    const allowed = await authenticateApiKey(request(), "models:read");
    expect(allowed).toMatchObject({ id:created.id, name:"integration test" });
    const denied = await authenticateApiKey(request(), "generate:documents");
    expect(denied).toBeInstanceOf(Response);
    if (denied instanceof Response) expect(denied.status).toBe(403);
    if (!(allowed instanceof Response)) await recordUsage({ requestId:allowed.requestId, keyId:allowed.id, userId, endpoint:"test", success:true });
    const limited = await authenticateApiKey(request(), "models:read");
    expect(limited).toBeInstanceOf(Response);
    if (limited instanceof Response) expect(limited.status).toBe(429);
    await revokeApiKey(created.id,userId);
    const revoked = await authenticateApiKey(request(),"models:read");
    expect(revoked).toBeInstanceOf(Response);
    if (revoked instanceof Response) expect(revoked.status).toBe(401);
  });

  it("rejects malformed document-generation input", () => {
    expect(() => GenerationInputSchema.parse({ type:"not-a-module" })).toThrow();
    expect(() => GenerationInputSchema.parse({ type:"lesson-plan", unknown:"nope" })).toThrow();
  });

  it("encrypts provider credentials at rest and validates the generated JSON document shape", async () => {
    const secret="test-upstream-secret-value";
    await saveProvider({ provider:"openai-compatible",label:providerLabel,baseUrl:"https://api.openai.com/v1",apiKey:secret,models:["test-model"],defaultModel:"test-model" },userId);
    const [provider]=await rows<{id:number;encrypted_api_key:string}>("SELECT id,encrypted_api_key FROM provider_settings WHERE label=?",[providerLabel]);
    providerId=provider.id;
    expect(provider.encrypted_api_key).not.toContain(secret);
    global.fetch=vi.fn(async()=>new Response(JSON.stringify({id:"completion-test",choices:[{message:{content:JSON.stringify({title:"Lesson plan",documentType:"lesson-plan",summary:"A test plan",sections:[{heading:"Objectives",content:"Learners identify key ideas."}],sources:[],reviewNotes:["Review before classroom use."],disclaimer:"Draft."})},finish_reason:"stop"}],usage:{prompt_tokens:20,completion_tokens:40}}),{status:200,headers:{"content-type":"application/json"}})) as typeof fetch;
    const generated=await generateDocument({type:"lesson-plan",subject:"Science",grade:"Grade 6",language:"English"});
    expect(generated.document.title).toBe("Lesson plan");
    expect(generated.document.sections[0]?.heading).toBe("Objectives");
    expect(generated.usage).toEqual({promptTokens:20,completionTokens:40});
  });

  it("uploads private text through the admin route and enforces collection task allowlists during retrieval", async () => {
    collectionId=randomUUID();
    await execute("INSERT INTO knowledge_collections (id,name,description,allowed_tasks,created_by) VALUES (?,?,?,?,?)", [collectionId,"Test source","Isolated test",JSON.stringify(["notes"]),userId]);
    const session=await createAppSession({openId:userId,email:"test@example.invalid",name:"Test Admin"});
    const form=new FormData();form.set("collectionId",collectionId);form.set("file",new File(["Fractions use equal parts. A numerator counts selected parts."],"fractions.txt",{type:"text/plain"}));
    const request=new NextRequest("https://app.invalid/api/admin/knowledge/documents",{method:"POST",headers:{cookie:`webdev_app_session=${session}`},body:form});
    const response=await uploadKnowledge(request);const result=await response.json();
    expect(response.status).toBe(201);expect(result.status).toBe("ready");expect(result.chunks).toBeGreaterThan(0);
    const allowed=await retrieveRelevantChunks("numerator counts selected parts",[collectionId],"notes");
    const denied=await retrieveRelevantChunks("numerator counts selected parts",[collectionId],"examination");
    expect(allowed[0]?.filename).toBe("fractions.txt");expect(allowed[0]?.text).toContain("numerator");expect(denied).toEqual([]);
  });

  it("persists OpenAI-compatible chat output in a key-owned conversation", async () => {
    const created=await createApiKey({name:"chat integration",permissions:["chat:completions"],requestsPerDay:10,tokensPerMonth:500,actor:userId});
    const request=new NextRequest("https://app.invalid/api/v1/chat/completions",{method:"POST",headers:{authorization:`Bearer ${created.secret}`,"content-type":"application/json"},body:JSON.stringify({messages:[{role:"user",content:"Explain one half."}]})});
    const response=await chatCompletions(request);const result=await response.json();
    expect(response.status).toBe(200);expect(result.conversation_id).toMatch(/^[0-9a-f-]{36}$/i);expect(result.choices[0].message.content).toContain("Lesson plan");
    const messages=await rows<{role:string;content:string}>("SELECT role,content FROM conversation_messages WHERE conversation_id=? ORDER BY id",[result.conversation_id]);
    expect(messages.map(row=>row.role)).toEqual(["user","assistant"]);
  });
});
