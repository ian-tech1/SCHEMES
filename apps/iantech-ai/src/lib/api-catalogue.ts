export type CatalogueEndpoint = {
  category: string;
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  description: string;
  scope: string;
  params?: { name: string; required: boolean; example: string }[];
};

/**
 * Public API catalogue (served at /api/catalogue, rendered by /catalogue
 * and /docs). Names for keys/billing/responses/education/analytics follow
 * the audit gap matrix slice plan; the integrator reconciles any endpoint
 * another slice landed under a different name before release.
 */
export const apiCategories = [
  { id: "generation", name: "AI Generation", blurb: "Create lesson plans, notes, schemes and professional documents." },
  { id: "education", name: "CBC Education", blurb: "Curriculum reference data and structural validation for CBC documents." },
  { id: "chat", name: "Chat & Assistants", blurb: "OpenAI-compatible conversations with optional knowledge grounding." },
  { id: "responses", name: "Responses API", blurb: "OpenAI-style Responses endpoint for stateful, tool-ready interactions." },
  { id: "multimodal", name: "Multimodal AI", blurb: "Embeddings and image-generation proxies for compatible upstream providers." },
  { id: "knowledge", name: "Knowledge Base (RAG)", blurb: "Hybrid semantic + lexical search over private and shared source collections, with citations." },
  { id: "documents", name: "Documents & Exports", blurb: "List, retrieve, edit and export generated documents (DOCX, PDF, XLSX, Markdown, TXT, CSV)." },
  { id: "models", name: "Models & Providers", blurb: "Discover configured model IDs without exposing provider secrets." },
  { id: "keys", name: "API Keys", blurb: "Create, edit, rotate and revoke scoped platform keys with quotas and policies." },
  { id: "billing", name: "Billing & Plans", blurb: "Plans, subscriptions, credits, checkout and invoices." },
  { id: "usage", name: "Usage & Operations", blurb: "Inspect key-scoped usage, quotas and service readiness." },
  { id: "analytics", name: "Analytics", blurb: "Usage, cost, error and latency breakdowns by key, provider, endpoint and user." },
  { id: "account", name: "Users & Account", blurb: "Registration, email verification, password reset and admin user/audit management." },
  { id: "integration", name: "Application Integrations", blurb: "Connect Schemes, MovieBox or other applications server-to-server." },
] as const;

const p = (name: string, example: string, required = true) => ({ name, required, example });

export const apiEndpoints: CatalogueEndpoint[] = [
  // Generation / education
  { category: "generation", method: "POST", path: "/api/v1/generate", description: "Create a structured educational or professional document.", scope: "generate:documents", params: [p("type", "lesson-plan")] },
  { category: "generation", method: "POST", path: "/api/v1/generate/{type}", description: "Generate a document with its type fixed in the URL.", scope: "generate:documents", params: [p("type", "scheme")] },
  { category: "generation", method: "POST", path: "/v1/generate", description: "Compatibility alias for document generation.", scope: "generate:documents", params: [p("type", "notes")] },
  { category: "education", method: "GET", path: "/api/v1/education/curriculum", description: "CBC curriculum reference: grades, subjects, strands and sub-strands.", scope: "generate:documents", params: [p("grade", "Grade 7", false), p("subject", "Mathematics", false)] },
  { category: "education", method: "POST", path: "/api/v1/education/validate", description: "Validate a generated document's structure (lesson counts, marks totals, blueprint).", scope: "generate:documents", params: [p("document", "{...}")] },
  // Chat / responses / conversations
  { category: "chat", method: "POST", path: "/api/v1/chat/completions", description: "OpenAI-compatible chat completions with streaming, JSON mode and knowledge grounding (collection_ids).", scope: "chat:completions", params: [p("messages", "[{role:user,content:...}]")] },
  { category: "chat", method: "POST", path: "/v1/chat/completions", description: "Compatibility alias for OpenAI-style SDKs and integrations.", scope: "chat:completions", params: [p("messages", "[{role:user,content:...}]")] },
  { category: "chat", method: "GET", path: "/api/v1/conversations", description: "List conversations owned by the calling key.", scope: "chat:completions" },
  { category: "chat", method: "GET", path: "/api/v1/conversations/{id}", description: "Read a conversation and its messages.", scope: "chat:completions", params: [p("id", "conversation-uuid")] },
  { category: "chat", method: "DELETE", path: "/api/v1/conversations/{id}", description: "Delete a conversation and its messages.", scope: "chat:completions", params: [p("id", "conversation-uuid")] },
  { category: "chat", method: "GET", path: "/v1/conversations", description: "Compatibility alias for conversation listing.", scope: "chat:completions" },
  { category: "responses", method: "POST", path: "/api/v1/responses", description: "Create a model response (OpenAI Responses-style) with optional knowledge grounding.", scope: "chat:completions", params: [p("input", "Explain fractions")] },
  { category: "responses", method: "POST", path: "/v1/responses", description: "Compatibility alias for the Responses endpoint.", scope: "chat:completions", params: [p("input", "Explain fractions")] },
  // Multimodal
  { category: "multimodal", method: "POST", path: "/api/v1/embeddings", description: "Create embeddings through a configured compatible provider.", scope: "embeddings:create", params: [p("input", "fractions lesson")] },
  { category: "multimodal", method: "POST", path: "/v1/embeddings", description: "Compatibility alias for embeddings.", scope: "embeddings:create", params: [p("input", "fractions lesson")] },
  { category: "multimodal", method: "POST", path: "/api/v1/images/generations", description: "Generate images through a configured compatible provider.", scope: "images:generate", params: [p("prompt", "A clean classroom infographic")] },
  { category: "multimodal", method: "POST", path: "/v1/images/generations", description: "Compatibility alias for image generation.", scope: "images:generate", params: [p("prompt", "A clean classroom infographic")] },
  // Knowledge RAG
  { category: "knowledge", method: "POST", path: "/api/v1/knowledge/search", description: "Hybrid semantic + lexical search over authorized collections, with citations. General collections match every task.", scope: "knowledge:search", params: [p("query", "fractions lesson"), p("collectionIds", "[uuid]")] },
  { category: "knowledge", method: "POST", path: "/v1/knowledge/search", description: "Compatibility alias for knowledge search.", scope: "knowledge:search", params: [p("query", "fractions lesson")] },
  { category: "knowledge", method: "GET", path: "/api/v1/knowledge/collections", description: "List collections the key owner may search (own + shared) to discover collection IDs.", scope: "knowledge:search" },
  { category: "knowledge", method: "POST", path: "/api/v1/knowledge/chat", description: "Document-grounded chat: cited answer from selected collections (needs knowledge:search + chat:completions).", scope: "knowledge:search + chat:completions", params: [p("query", "What does the policy say?"), p("collectionIds", "[uuid]")] },
  // Documents
  { category: "documents", method: "GET", path: "/api/v1/documents", description: "List documents generated by your keys, newest first.", scope: "generate:documents" },
  { category: "documents", method: "GET", path: "/api/v1/documents/{id}", description: "Retrieve one generated document you own.", scope: "generate:documents", params: [p("id", "document-uuid")] },
  { category: "documents", method: "PATCH", path: "/api/v1/documents/{id}", description: "Edit a generated document you own (title/sections).", scope: "generate:documents", params: [p("id", "document-uuid")] },
  { category: "documents", method: "DELETE", path: "/api/v1/documents/{id}", description: "Delete one generated document you own.", scope: "generate:documents", params: [p("id", "document-uuid")] },
  { category: "documents", method: "GET", path: "/api/v1/documents/{id}/export?format=docx", description: "Export a document you own as docx, pdf, xlsx, md, txt or csv.", scope: "generate:documents", params: [p("id", "document-uuid")] },
  { category: "documents", method: "GET", path: "/v1/documents", description: "Compatibility alias for document listing.", scope: "generate:documents" },
  // Models / providers
  { category: "models", method: "GET", path: "/api/v1/models", description: "List configured model IDs and providers without credentials.", scope: "models:read" },
  { category: "models", method: "GET", path: "/api/v1/models/{id}", description: "Retrieve one configured model and its capabilities/pricing.", scope: "models:read", params: [p("id", "gpt-4o-mini")] },
  { category: "models", method: "GET", path: "/v1/models", description: "Compatibility alias for OpenAI-style clients.", scope: "models:read" },
  { category: "models", method: "GET", path: "/v1/models/{id}", description: "Compatibility alias for single-model retrieval.", scope: "models:read", params: [p("id", "gpt-4o-mini")] },
  // Keys (session-authenticated management)
  { category: "keys", method: "GET", path: "/api/admin/keys", description: "List your API keys (admins see all) with scopes, quotas and last use.", scope: "Session" },
  { category: "keys", method: "POST", path: "/api/admin/keys", description: "Create a scoped API key; the secret is shown once.", scope: "Session", params: [p("name", "Schemes production")] },
  { category: "keys", method: "PATCH", path: "/api/admin/keys/{id}", description: "Edit a key's name, scopes, quotas, expiry or policy.", scope: "Session", params: [p("id", "key-uuid")] },
  { category: "keys", method: "POST", path: "/api/admin/keys/{id}/rotate", description: "Rotate a key secret in place; the old secret stops working.", scope: "Session", params: [p("id", "key-uuid")] },
  { category: "keys", method: "DELETE", path: "/api/admin/keys/{id}", description: "Revoke an API key immediately.", scope: "Session", params: [p("id", "key-uuid")] },
  { category: "keys", method: "GET", path: "/api/admin/keys/{id}/usage", description: "Per-key usage, quota remaining and recent requests.", scope: "Session", params: [p("id", "key-uuid")] },
  // Billing (session-authenticated)
  { category: "billing", method: "GET", path: "/api/billing/plans", description: "List available plans with quotas and pricing.", scope: "Session" },
  { category: "billing", method: "GET", path: "/api/billing/subscription", description: "Current subscription, plan limits and credit balance.", scope: "Session" },
  { category: "billing", method: "POST", path: "/api/billing/checkout", description: "Start checkout (M-Pesa / card) for a plan or credit top-up.", scope: "Session", params: [p("planId", "pro")] },
  { category: "billing", method: "GET", path: "/api/billing/invoices", description: "List invoices and payment history.", scope: "Session" },
  { category: "billing", method: "POST", path: "/api/billing/cancel", description: "Cancel the current subscription at period end.", scope: "Session" },
  // Usage / analytics / health
  { category: "usage", method: "GET", path: "/api/v1/usage", description: "Read request, token, cost and failure totals for the calling key.", scope: "usage:read" },
  { category: "usage", method: "GET", path: "/v1/usage", description: "Compatibility alias for key usage.", scope: "usage:read" },
  { category: "usage", method: "GET", path: "/api/v1/health", description: "Check service and database readiness.", scope: "Public" },
  { category: "usage", method: "GET", path: "/v1/health", description: "Compatibility alias for health.", scope: "Public" },
  { category: "analytics", method: "GET", path: "/api/admin/analytics", description: "Breakdowns by key, provider, endpoint and user with error/latency stats.", scope: "Session (admin)" },
  { category: "analytics", method: "GET", path: "/api/admin/analytics/export?format=csv", description: "Export analytics as CSV.", scope: "Session (admin)" },
  { category: "analytics", method: "GET", path: "/api/admin/overview", description: "Dashboard totals, provider health and recent activity.", scope: "Session (admin)" },
  // Account / users / audit
  { category: "account", method: "POST", path: "/api/auth/local/register", description: "Register a local account; sends an email-verification link when SMTP is configured.", scope: "Public", params: [p("email", "you@example.com")] },
  { category: "account", method: "POST", path: "/api/auth/local/login", description: "Sign in with email and password (DB-backed throttling).", scope: "Public", params: [p("email", "you@example.com")] },
  { category: "account", method: "POST", path: "/api/auth/local/verify-email", description: "Consume an email-verification token.", scope: "Public", params: [p("token", "one-time-token")] },
  { category: "account", method: "POST", path: "/api/auth/local/resend-verification", description: "Resend your verification email.", scope: "Session" },
  { category: "account", method: "POST", path: "/api/auth/local/forgot-password", description: "Request a password-reset email (generic response).", scope: "Public", params: [p("email", "you@example.com")] },
  { category: "account", method: "POST", path: "/api/auth/local/reset-password", description: "Reset your password with a one-time token; revokes other sessions.", scope: "Public", params: [p("token", "one-time-token")] },
  { category: "account", method: "POST", path: "/api/auth/local/change-password", description: "Change your password while signed in.", scope: "Session" },
  { category: "account", method: "GET", path: "/api/auth/me", description: "Current session user, role, status and capabilities.", scope: "Session" },
  { category: "account", method: "GET", path: "/api/admin/users", description: "List/search users with role, status and activity counts.", scope: "Session (admin)" },
  { category: "account", method: "POST", path: "/api/admin/users", description: "Create a local user account with a role.", scope: "Session (admin)" },
  { category: "account", method: "PATCH", path: "/api/admin/users/{id}", description: "Change role, suspend/reactivate, or mark email verified.", scope: "Session (admin)", params: [p("id", "user-id")] },
  { category: "account", method: "POST", path: "/api/admin/users/{id}", description: "Issue a one-time password-reset/verification link or revoke sessions.", scope: "Session (admin)", params: [p("action", "issue-password-reset")] },
  { category: "account", method: "GET", path: "/api/admin/audit", description: "Search the audit log (actor, action, target, date range).", scope: "Session (admin)" },
  // Integration
  { category: "integration", method: "GET", path: "/api/openapi.json", description: "OpenAPI 3.1 specification for the whole API.", scope: "Public" },
  { category: "integration", method: "GET", path: "/api/catalogue", description: "Machine-readable version of this catalogue.", scope: "Public" },
];

export function publicCatalogue() {
  return { categories: apiCategories, endpoints: apiEndpoints };
}
