import type { Metadata } from "next";
import { Projects } from "@/components/projects";
import { requireUser } from "@/lib/auth";
import { listProjects, listTasks } from "@/lib/data";
import { getSettings } from "@/lib/rates";

export const metadata: Metadata = { title: "Proyectos" };

export default async function ProjectsPage({ searchParams }: PageProps<"/proyectos">) {
  await requireUser();
  const [projects, tasks, { base, second, rates }, { nuevo }] = await Promise.all([
    listProjects(),
    listTasks(),
    getSettings(),
    searchParams,
  ]);
  return (
    <main className="wrap main">
      <Projects projects={projects} tasks={tasks} view={{ base, second, rates }} startNew={Boolean(nuevo)} />
    </main>
  );
}
