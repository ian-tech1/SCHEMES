import { z } from "zod";
import { ALL_DOCUMENT_TYPE_IDS } from "@/lib/cbc/document-types";

export const ProfileInputSchema = z.object({
  name: z.string().trim().min(2).max(140),
  taskType: z.enum(["general", ...ALL_DOCUMENT_TYPE_IDS]).default("general"),
  identityText: z.string().max(4000).default(""),
  systemInstructions: z.string().max(12000).default(""),
  styleText: z.string().max(4000).default(""),
  responseFormat: z.enum(["markdown", "json"]).default("markdown"),
  language: z.string().max(80).default("English"),
  subjectRules: z.string().max(5000).default(""),
  curriculumRules: z.string().max(5000).default(""),
  documentRules: z.string().max(5000).default(""),
  collectionIds: z.array(z.string().uuid()).max(20).default([]),
  providerId: z.number().int().positive().nullable().default(null),
  model: z.string().max(160).default(""),
  isDefault: z.boolean().default(false),
}).strict();
