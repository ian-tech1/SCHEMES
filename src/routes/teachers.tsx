import { createFileRoute } from "@tanstack/react-router";
import { TeachersPage } from "@/components/learning/LearningHub";
export const Route = createFileRoute("/teachers")({ component: TeachersPage });
