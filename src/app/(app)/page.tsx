import Link from "next/link";
import { Composer } from "@/components/composer";
import { Result, RunCard } from "@/components/run-card";
import { StartPanel } from "@/components/start-panel";
import { TaskCard } from "@/components/task-card";
import { getDb } from "@/db";
import { requireUser } from "@/lib/auth";
import { CENT, monthUsage } from "@/lib/budget";
import { keyInfo, listApproved, listProjects, listRuns, listTasks } from "@/lib/data";
import { longDay, today } from "@/lib/dates";
import { estimate, formatTokens, suggest, sum } from "@/lib/estimate";
import { equivalent, main } from "@/lib/money";
import { getSettings } from "@/lib/rates";

export default async function Day({ searchParams }: PageProps<"/">) {
  await requireUser();
  const [projects, tasks, money, { proyecto }, runs, approved, key, usage] = await Promise.all([
    listProjects(),
    listTasks(),
    getSettings(),
    searchParams,
    listRuns(),
    listApproved(),
    keyInfo("anthropic"),
    getDb().then(monthUsage),
  ]);
  const view = { base: money.base, second: money.second, rates: money.rates };
  const now = today();
  const total = sum(tasks.map((t) => estimate(t.title, t.model ?? suggest(t.title).tier)));
  const working = runs.some((r) => ["starting", "running", "pausing"].includes(r.status));
  const room =
    money.monthlyCapMicros === null
      ? Infinity
      : money.monthlyCapMicros - usage.total.spent - usage.total.reserved;
  const left = Object.fromEntries(
    projects.map((p) => {
      const { spent, reserved } = usage.of(p.id);
      return [p.id, Math.min(room, p.budgetMicros - spent - reserved)];
    }),
  );
  const count = tasks.length === 1 ? "1 tarea" : `${tasks.length} tareas`;

  return (
    <main className="wrap main">
      <div className="head">
        <p className="mute">{longDay(now)}</p>
        <h1>¿Qué hacemos hoy?</h1>
        <p className="mute lead">Anotá tus tareas y te sugiero con qué modelo hacerlas y cuánto costarían.</p>
      </div>

      {runs.length > 0 && (
        <section className="stack" aria-label="Trabajo de los agentes">
          <h2>{working ? "Tu agente está trabajando" : "Te espera a vos"}</h2>
          <div className="cards wide">
            {runs.map((run) => (
              <RunCard
                key={run.id} run={run} view={view}
                project={projects.find((p) => p.id === run.projectId)}
              />
            ))}
          </div>
        </section>
      )}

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
                  <p className="total num">
                    {count}, hasta <b data-testid="total">{main(total.micros[1], view)}</b>{" "}
                    <span className="mute sm">
                      {[equivalent(total.micros[1], view), `${formatTokens(total.tokens[1])} tokens`].filter(Boolean).join(" · ")}.
                      Es un estimado aproximado.
                    </span>
                  </p>
                </>
              )}
            </section>
          </div>
          <section className="stack aside">
            <div className="step"><i>3</i><h2>Empezá</h2></div>
            <StartPanel
              tasks={tasks} projects={projects} view={view} left={left}
              hasKey={key !== null} working={working}
            />
          </section>
        </div>
      )}

      {approved.length > 0 && (
        <section className="stack">
          <h2>Terminadas</h2>
          {approved.map((run) => (
            <article key={run.id} className="panel stack tight" aria-label={run.title}>
              <div className="row between">
                <h3 className="wordy grow">{run.title}</h3>
                <span className="num">{main(run.costCents * CENT, view)}</span>
              </div>
              <Result run={run} />
            </article>
          ))}
        </section>
      )}
    </main>
  );
}
