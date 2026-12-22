import type { Metadata } from "next";
import { Projects } from "@/components/projects";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/db";
import { monthUsage } from "@/lib/budget";
import { listProjects, listTasks } from "@/lib/data";
import { getSettings } from "@/lib/rates";

export const metadata: Metadata = { title: "Proyectos" };

export default async function ProjectsPage({ searchParams }: PageProps<"/proyectos">) {
  await requireUser();
  const [projects, tasks, { base, second, rates }, { nuevo }, usage] = await Promise.all([
    listProjects(),
    listTasks(),
    getSettings(),
    searchParams,
    getDb().then(monthUsage),
  ]);
  const used = Object.fromEntries(
    projects.map(({ id }) => [id, usage.of(id).spent + usage.of(id).reserved]),
  );
  return (
    <main className="wrap main">
      <Projects
        projects={projects} tasks={tasks} used={used}
        view={{ base, second, rates }} startNew={Boolean(nuevo)}
      />
    </main>
  );
}
