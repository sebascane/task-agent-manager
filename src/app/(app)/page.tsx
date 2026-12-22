import Link from "next/link";
import { Composer } from "@/components/composer";
import { TaskCard } from "@/components/task-card";
import { requireUser } from "@/lib/auth";
import { listProjects, listTasks } from "@/lib/data";
import { longDay, today } from "@/lib/dates";
import { estimate, formatTokens, suggest, sum } from "@/lib/estimate";
import { equivalent, main } from "@/lib/money";
import { getSettings } from "@/lib/rates";

export default async function Day({ searchParams }: PageProps<"/">) {
  await requireUser();
  const [projects, tasks, money, { proyecto }] = await Promise.all([
    listProjects(),
    listTasks(),
    getSettings(),
    searchParams,
  ]);
  const view = { base: money.base, second: money.second, rates: money.rates };
  const now = today();
  const total = sum(tasks.map((t) => estimate(t.title, t.model ?? suggest(t.title).tier)));
  const count = tasks.length === 1 ? "1 tarea" : `${tasks.length} tareas`;

  return (
    <main className="wrap main">
      <div className="head">
        <p className="mute">{longDay(now)}</p>
        <h1>¿Qué hacemos hoy?</h1>
        <p className="mute lead">Anotá tus tareas y te sugiero con qué modelo hacerlas y cuánto costarían.</p>
      </div>

      {projects.length === 0 ? (
        <section className="panel stack">
          <h2>Primero, un proyecto</h2>
          <p>Cada tarea pertenece a un proyecto con su propio presupuesto.</p>
          <div>
            <Link className="btn pri" href="/proyectos?nuevo=1">Crear mi primer proyecto</Link>
          </div>
        </section>
      ) : (
        <div className="cols">
          <div className="stack wide">
            <section className="stack">
              <div className="step"><i>1</i><h2>Anotá tus tareas</h2></div>
              <Composer
                key={typeof proyecto === "string" ? proyecto : ""}
                projects={projects}
                initial={typeof proyecto === "string" ? proyecto : undefined}
                view={view}
              />
            </section>
            <section className="stack">
              <div className="step"><i>2</i><h2>Revisá modelo y costo</h2></div>
              {tasks.length === 0 ? (
                <p className="empty mute">Todavía no hay tareas. Anotá la primera arriba.</p>
              ) : (
                <>
                  <p className="mute sm">Tocá una tarea para cambiar el modelo, la fecha o el texto.</p>
                  {tasks.map((task) => (
                    <TaskCard
                      key={task.id}
                      task={task}
                      project={projects.find((p) => p.id === task.projectId)!}
                      view={view}
                      today={now}
                    />
                  ))}
                </>
              )}
            </section>
          </div>
          <section className="stack aside">
            <div className="step"><i>3</i><h2>Empezá</h2></div>
            <div className="panel stack num">
              <div>
                <p className="mute sm">{count}, hasta</p>
                <p className="big" data-testid="total">{main(total.micros[1], view)}</p>
                <p className="mute">{equivalent(total.micros[1], view)}</p>
                <p>{formatTokens(total.tokens[1])} tokens</p>
              </div>
              <p className="mute sm">
                Es una estimación aproximada. Va a mejorar con el gasto real de tus tareas.
              </p>
              <p className="sm">
                Todavía no hay agentes conectados, así que nada de esto gasta. Vas a poder empezar desde
                acá en la próxima etapa.
              </p>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
