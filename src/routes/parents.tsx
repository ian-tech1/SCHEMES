import { createFileRoute } from "@tanstack/react-router";
import { ParentsPage } from "@/components/learning/LearningHub";
export const Route = createFileRoute("/parents")({ component: ParentsPage });
