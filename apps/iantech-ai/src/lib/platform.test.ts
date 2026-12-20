import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { execute, rows } from "@/lib/db";
import { createApiKey, revokeApiKey, listApiKeys } from "@/lib/key-service";
import { authenticateApiKey, recordUsage } from "@/lib/api-auth";
import { saveProvider, removeProvider } from "@/lib/provider-settings";
import { generateDocument, GenerationInputSchema } from "@/lib/generation";
import { retrieveRelevantChunks } from "@/lib/knowledge-search";
import { assertPublicResolvedAddresses, assertSafeProviderBaseUrl } from "@/lib/provider-network";
import { createAppSession } from "@/lib/auth";
import { NextRequest } from "next/server";
import { POST as uploadKnowledge } from "../../app/api/admin/knowledge/documents/route";
import { POST as chatCompletions } from "../../app/api/v1/chat/completions/route";
import { GET as exportDocument } from "../../app/api/v1/documents/[id]/export/route";
import { Document, Paragraph, Packer } from "docx";

process.env.AI_APP_SECRET ||= "a".repeat(64);
const userId = `test-${randomUUID()}`;
const providerLabel = `test-provider-${randomUUID()}`;
const providerIds: number[] = [];
let collectionId: string | undefined;
const originalFetch = global.fetch;

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
describe.skipIf(!hasDb)("IAN TECH AI platform workflows (integration, needs DATABASE_URL)", () => {
  beforeAll(async () => { await execute("INSERT INTO app_users (user_id,email,display_name,role) VALUES (?,?,?,?)", [userId, "test@example.invalid", "Test Admin", "admin"]); });
  afterAll(async () => {
    global.fetch = originalFetch;
    for (const id of providerIds) await removeProvider(id, userId).catch(() => undefined);
    if (collectionId) await execute("DELETE FROM knowledge_collections WHERE id=?", [collectionId]).catch(() => undefined);
    await execute("DELETE FROM conversations WHERE api_key_id IN (SELECT id FROM api_keys WHERE created_by=?)", [userId]).catch(() => undefined);
    await execute("DELETE FROM usage_events WHERE api_key_id IN (SELECT id FROM api_keys WHERE created_by=?)", [userId]).catch(() => undefined);
    await execute("DELETE FROM api_keys WHERE created_by=?", [userId]).catch(() => undefined);
    await execute("DELETE FROM app_users WHERE user_id=?", [userId]).catch(() => undefined);
  });

  it("issues a once-shown prefixed key, verifies scopes and enforces revocation", async () => {
    const created = await createApiKey({ name:"integration test", permissions:["models:read"], requestsPerDay:1, tokensPerMonth:100, actor:userId });
    expect(created.secret).toMatch(/^ITAI_/);
    const listed = await listApiKeys(); expect(JSON.stringify(listed)).not.toContain(created.secret);
    const request = () => new Request("https://app.invalid/api/v1/models", { headers:{ authorization:`Bearer ${created.secret}` } });
    const allowed = await authenticateApiKey(request(), "models:read"); expect(allowed).toMatchObject({ id:created.id, name:"integration test" });
    const denied = await authenticateApiKey(request(), "generate:documents"); expect(denied).toBeInstanceOf(Response); if (denied instanceof Response) expect(denied.status).toBe(403);
    if (!(allowed instanceof Response)) await recordUsage({ requestId:allowed.requestId, keyId:allowed.id, userId, endpoint:"test", success:true });
    const limited = await authenticateApiKey(request(), "models:read"); expect(limited).toBeInstanceOf(Response); if (limited instanceof Response) expect(limited.status).toBe(429);
    await revokeApiKey(created.id,userId); const revoked = await authenticateApiKey(request(),"models:read"); expect(revoked).toBeInstanceOf(Response); if (revoked instanceof Response) expect(revoked.status).toBe(401);
  });

  it("rejects malformed document-generation input", () => {
    expect(() => GenerationInputSchema.parse({ type:"not-a-module" })).toThrow();
    expect(() => GenerationInputSchema.parse({ type:"lesson-plan", unknown:"nope" })).toThrow();
  });

  it("rejects past key expiries and atomically reserves concurrent request/token quota", async () => {
    await expect(createApiKey({ name:"expired key",permissions:["models:read"],requestsPerDay:10,tokensPerMonth:100,expiresAt:new Date(Date.now()-60_000).toISOString(),actor:userId })).rejects.toThrow(/future date/);
    const created = await createApiKey({ name:"quota race",permissions:["models:read"],requestsPerDay:100,tokensPerMonth:10,actor:userId });
    const request = () => new Request("https://app.invalid/api/v1/models",{headers:{authorization:`Bearer ${created.secret}`}});
    const results = await Promise.all(Array.from({length:8},()=>authenticateApiKey(request(),"models:read",10)));
    const allowed = results.filter((result)=>!(result instanceof Response)); const limited = results.filter((result)=>result instanceof Response) as Response[];
    expect(allowed).toHaveLength(1); expect(limited).toHaveLength(7); expect(limited.every((response)=>response.status===429)).toBe(true);
    if (!(allowed[0] instanceof Response)) await recordUsage({requestId:allowed[0].requestId,keyId:allowed[0].id,userId,endpoint:"test/quota",promptTokens:10,success:true});
    await execute("UPDATE api_keys SET expires_at=UTC_TIMESTAMP()-INTERVAL 1 SECOND WHERE id=?",[created.id]);
    const expired = await authenticateApiKey(request(),"models:read"); expect(expired).toBeInstanceOf(Response); if(expired instanceof Response)expect(expired.status).toBe(401);
  });

  it("rejects local/private provider URLs and mixed private DNS answers", () => {
    expect(() => assertSafeProviderBaseUrl("http://api.example.com/v1")).toThrow();
    expect(() => assertSafeProviderBaseUrl("https://localhost/v1")).toThrow();
    expect(() => assertSafeProviderBaseUrl("https://192.168.1.10/v1")).toThrow();
    expect(() => assertSafeProviderBaseUrl("https://[fd00::1]/v1")).toThrow();
    expect(() => assertPublicResolvedAddresses([{address:"8.8.8.8",family:4},{address:"127.0.0.1",family:4}])).toThrow(/private or non-public/);
    expect(() => assertPublicResolvedAddresses([{address:"2001:4860:4860::8888",family:6}])).not.toThrow();
  });

  it("encrypts provider credentials and fails over in configured priority while enforcing model allowlists", async () => {
    const secret = "test-upstream-secret-value";
    await saveProvider({provider:"openai-compatible",label:providerLabel,baseUrl:"https://8.8.8.8/v1",apiKey:secret,models:["test-model"],defaultModel:"test-model",failoverPriority:10},userId);
    const backupLabel = `${providerLabel}-backup`;
    await saveProvider({provider:"openai-compatible",label:backupLabel,baseUrl:"https://1.1.1.1/v1",apiKey:`${secret}-backup`,models:["test-model"],defaultModel:"test-model",failoverPriority:20},userId);
    const [provider] = await rows<{id:number;encrypted_api_key:string}>("SELECT id,encrypted_api_key FROM provider_settings WHERE label=?",[providerLabel]);
    providerIds.push(provider.id); const [backup] = await rows<{id:number}>("SELECT id FROM provider_settings WHERE label=?",[backupLabel]); providerIds.push(backup.id);
    expect(provider.encrypted_api_key).not.toContain(secret);
    const content = JSON.stringify({title:"Lesson plan",documentType:"lesson-plan",summary:"A test plan",sections:[{heading:"Objectives",content:"Learners identify key ideas."}],sources:[],reviewNotes:["Review before classroom use."],disclaimer:"Draft."});
    let fetchCount = 0;
    global.fetch = vi.fn(async () => { fetchCount++; if(fetchCount===1)return new Response("upstream unavailable",{status:503}); return new Response(JSON.stringify({id:"completion-test",choices:[{message:{content},finish_reason:"stop"}],usage:{prompt_tokens:20,completion_tokens:40}}),{status:200,headers:{"content-type":"application/json"}}); }) as typeof fetch;
    const generated = await generateDocument({type:"lesson-plan",subject:"Science",grade:"Grade 6",language:"English"},userId);
    expect(generated.document.title).toBe("Lesson plan"); expect(generated.document.sections[0]?.heading).toBe("Objectives");
    expect(generated.usage).toEqual({promptTokens:20,completionTokens:40}); expect(generated.providerId).toBe(backup.id); expect(fetchCount).toBe(2);
    const { completeChat } = await import("@/lib/provider");
    await expect(completeChat({model:"unconfigured-model",messages:[{role:"user",content:"hello"}]})).rejects.toThrow(/not enabled/);
  });

  it("uploads private text and applies collection task allowlists and owner scoping", async () => {
    collectionId = randomUUID();
    await execute("INSERT INTO knowledge_collections (id,name,description,allowed_tasks,created_by) VALUES (?,?,?,?,?)",[collectionId,"Test source","Isolated test",JSON.stringify(["notes"]),userId]);
    const session = await createAppSession({openId:userId,email:"test@example.invalid",name:"Test Admin"});
    const form = new FormData(); form.set("collectionId",collectionId); form.set("file",new File(["Fractions use equal parts. A numerator counts selected parts."],"fractions.txt",{type:"text/plain"}));
    const request = new NextRequest("https://app.invalid/api/admin/knowledge/documents",{method:"POST",headers:{cookie:`webdev_app_session=${session}`},body:form});
    const response = await uploadKnowledge(request); const result = await response.json(); expect(response.status).toBe(201); expect(result.status).toBe("ready"); expect(result.chunks).toBeGreaterThan(0);
    const allowed = await retrieveRelevantChunks("numerator counts selected parts",[collectionId],"notes",userId);
    const denied = await retrieveRelevantChunks("numerator counts selected parts",[collectionId],"examination",userId);
    const wrongOwner = await retrieveRelevantChunks("numerator counts selected parts",[collectionId],"notes",`other-${userId}`);
    expect(allowed[0]?.filename).toBe("fractions.txt"); expect(allowed[0]?.text).toContain("numerator"); expect(denied).toEqual([]); expect(wrongOwner).toEqual([]);
  });

  it("persists OpenAI-compatible chat output in a key-owned conversation", async () => {
    const created = await createApiKey({name:"chat integration",permissions:["chat:completions"],requestsPerDay:10,tokensPerMonth:10_000,actor:userId});
    const request = new NextRequest("https://app.invalid/api/v1/chat/completions",{method:"POST",headers:{authorization:`Bearer ${created.secret}`,"content-type":"application/json"},body:JSON.stringify({messages:[{role:"user",content:"Explain one half."}]})});
    const response = await chatCompletions(request); const result = await response.json(); expect(response.status).toBe(200); expect(result.conversation_id).toMatch(/^[0-9a-f-]{36}$/i); expect(result.choices[0].message.content).toContain("Lesson plan");
    const messages = await rows<{role:string;content:string}>("SELECT role,content FROM conversation_messages WHERE conversation_id=? ORDER BY id",[result.conversation_id]); expect(messages.map((row)=>row.role)).toEqual(["user","assistant"]);
  });

  it("round-trips Excel workbook buffers used by the document export and knowledge ingestion dependencies", async () => {
    const ExcelJS = (await import("exceljs")).default; const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet("Input"); sheet.addRow(["Heading","Cells"]); sheet.addRow(["Fractions","Equal parts"]);
    const binary = Buffer.from(await workbook.xlsx.writeBuffer()); const loaded = new ExcelJS.Workbook(); await loaded.xlsx.load(binary as never);
    expect(loaded.getWorksheet("Input")?.getCell("A2").text).toBe("Fractions");
    const apiKey = await createApiKey({name:"xlsx export",permissions:["generate:documents"],requestsPerDay:10,tokensPerMonth:1000,actor:userId});
    const documentId = randomUUID(); const document = {title:"Test Scheme",summary:"Test summary",sections:[{heading:"Objectives",content:"Recognize equal parts.",rows:[["Week","Topic"],["1","Fractions"]]}],sources:[],reviewNotes:["Teacher review required."],disclaimer:"Draft."};
    await execute("INSERT INTO generated_documents (id,title,document_type,document_json,provider,model,api_key_id,created_by) VALUES (?,?,?,?,?,?,?,?)",[documentId,document.title,"scheme",JSON.stringify(document),"test","test-model",apiKey.id,userId]);
    const exportRequest = new NextRequest(`https://app.invalid/api/v1/documents/${documentId}/export?format=xlsx`,{headers:{authorization:`Bearer ${apiKey.secret}`}});
    const exported = await exportDocument(exportRequest,{params:Promise.resolve({id:documentId})}); expect(exported.status).toBe(200); expect(exported.headers.get("content-type")).toContain("spreadsheetml");
    const exportedWorkbook = new ExcelJS.Workbook(); await exportedWorkbook.xlsx.load(Buffer.from(await exported.arrayBuffer()) as never); expect(exportedWorkbook.getWorksheet("Document")?.getCell("B1").text).toBe("Test Scheme");
    await execute("DELETE FROM generated_documents WHERE id=?",[documentId]);
    const docx = Buffer.from(await Packer.toBuffer(new Document({sections:[{children:[new Paragraph("Lesson notes: fractions")]}]})));
    expect(docx.subarray(0,2).toString()).toBe("PK");
  });
});
