import { createFileRoute } from "@tanstack/react-router";
import { TeacherDeskPage } from "@/components/teacher-desk";
export const Route = createFileRoute("/teacher-desk")({ component: TeacherDeskPage });
