import { createFileRoute } from "@tanstack/react-router";
import { LabsPage } from "@/components/learning/LearningHub";
export const Route = createFileRoute("/labs")({ component: LabsPage });
