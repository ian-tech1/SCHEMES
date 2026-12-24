import { createFileRoute } from "@tanstack/react-router";
import { PricingPage } from "@/components/learning/LearningHub";
export const Route = createFileRoute("/pricing")({ component: PricingPage });
