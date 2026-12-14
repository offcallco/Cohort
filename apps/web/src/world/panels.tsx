import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Bot, Project, WorkspaceWithProjects, MergeRequestDetail, ProposedIssue, RunSummary, Villager, WorkItemStory, WorkshopDetail, WorkshopSummary, WorldBuilding, WorldState } from "@cohort/shared";
import { api } from "../api.ts";
import { Markdown } from "../components/Markdown.tsx";
import { timeAgo } from "../format.ts";
import { useApi } from "../hooks.ts";
import type { BuildingPlan } from "./layout.ts";

// Game-style panels for the world view. Links open the classic UI in a new tab, so your place
// in the world is kept.

export function Panel({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="mc-overlay" onMouseDown={onClose}>
      <section className={`mc-panel${wide ? " wide" : ""}`} role="dialog" aria-label={typeof title === "string" ? title : undefined} onMouseDown={(e) => e.stopPropagation()}>
        <header className="mc-title">
          <span>{title}</span>
          <button className="mc-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <div className="mc-body">{children}</div>
      </section>
    </div>
  );
}

function useAction(after?: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const run = async (path: string, body: object = {}, message = "Done.") => {
    setBusy(true);
    try {
      await api(path, { method: "POST", body });
      setError(null);
      setDone(message);
      after?.();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, done, run };
}

const issuePath = (href: string | null) => {
  const m = href?.match(/^\/([^/]+)\/([^/]+)\/issues\/(\d+)/);
  return m ? `/api/projects/${m[1]}/${m[2]}/issues/${m[3]}` : null;
};
const mrPath = (href: string | null) => {
  const m = href?.match(/^\/([^/]+)\/([^/]+)\/merge_requests\/(\d+)/);
  return m ? `/api/projects/${m[1]}/${m[2]}/merge_requests/${m[3]}` : null;
};

// A short instruction for the agent, sent with one button.
function Note(props: { ask: string; submit: string; busy: boolean; onCancel: () => void; onSend: (note: string) => void }) {
  const [note, setNote] = useState("");
  return (
    <form
      className="mc-stack"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        props.onSend(note);
      }}
    >
      <label className="mc-label">
        {props.ask}
        <textarea className="mc-input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
      </label>
      <div className="mc-row">
        <button className="mc-button" disabled={props.busy || !note.trim()}>
          {props.submit}
        </button>
        <button type="button" className="mc-button" onClick={props.onCancel}>
          Back
        </button>
      </div>
    </form>
  );
}

// --- Villagers ----------------------------------------------------------------------------

export function VillagerPanel({ villager: v, building, onClose, onChanged, onAskJeb }: { villager: Villager; building: WorldBuilding; onClose: () => void; onChanged: () => void; onAskJeb: () => void }) {
  const mood = { working: "Working", waiting: "Waiting", hand_up: "Needs you", idle: "Free" }[v.mood];
  return (
    <Panel title={`${v.agent} · ${building.workspace}/${building.slug}`} onClose={onClose}>
      <p className={`mc-mood mood-${v.mood}`}>{mood}</p>
      {v.task && <p className="mc-task">{v.task}</p>}
      <p>{v.says}</p>
      {v.need ? (
        <NeedActions villager={v} onChanged={onChanged} />
      ) : v.jobId ? (
        <RunActions jobId={v.jobId} onChanged={onChanged} />
      ) : (
        <div className="mc-row">
          <button className="mc-button" onClick={onAskJeb}>
            Plan work with Jeb
          </button>
        </div>
      )}
      {v.href && (
        <p className="mc-small">
          <a href={v.href} target="_blank" rel="noreferrer">
            Open in the classic view ↗
          </a>
        </p>
      )}
    </Panel>
  );
}

function RunActions({ jobId, onChanged }: { jobId: number; onChanged: () => void }) {
  const { data, reload } = useApi<{ run: RunSummary }>(`/api/jobs/${jobId}/summary`, { pollMs: 2000 });
  const { busy, error, run } = useAction(() => {
    void reload();
    onChanged();
  });
  const [stopping, setStopping] = useState(false);
  if (!data) return <p className="mc-small">Checking on the run…</p>;
  const job = data.run.job;
  const active = job.status === "running" || job.status === "queued";
  return (
    <div className="mc-stack">
      {data.run.steps.length > 0 && (
        <ul className="mc-list">
          {data.run.steps.map((s, i) => (
            <li key={i}>
              {s.state === "done" ? "✔" : s.state === "current" ? "▶" : "✖"} {s.label}
              {s.detail && <span className="mc-small"> {s.detail}</span>}
            </li>
          ))}
        </ul>
      )}
      {active && (
        <div className="mc-row">
          {job.status === "running" &&
            (job.pausedAt ? (
              <button className="mc-button" disabled={busy} onClick={() => run(`/api/jobs/${jobId}/resume`)}>
                Resume
              </button>
            ) : (
              <button className="mc-button" disabled={busy} onClick={() => run(`/api/jobs/${jobId}/pause`)}>
                Pause
              </button>
            ))}
          {stopping ? (
            <>
              <button className="mc-button danger" disabled={busy} onClick={() => run(`/api/jobs/${jobId}/cancel`)}>
                Stop it
              </button>
              <button className="mc-button" onClick={() => setStopping(false)}>
                Keep going
              </button>
            </>
          ) : (
            <button className="mc-button" onClick={() => setStopping(true)}>
              Stop
            </button>
          )}
        </div>
      )}
      {stopping && <p className="mc-small">Changes it hasn't pushed yet are discarded; anything on its branch stays.</p>}
      {job.pausedAt && <p className="mc-small">Paused. A long pause can make the agent's connection to its model time out.</p>}
      {error && <p className="mc-error">{error}</p>}
    </div>
  );
}

function NeedActions({ villager: v, onChanged }: { villager: Villager; onChanged: () => void }) {
  const need = v.need!;
  const issue = issuePath(v.href);
  const mr = mrPath(v.href);
  const { busy, error, done, run } = useAction(onChanged);
  const [mode, setMode] = useState<"changes" | "redirect" | null>(null);

  // What the villager wants you to look at.
  const story = useApi<{ story: WorkItemStory }>(need.kind === "plan" && issue ? `${issue}/story` : null).data?.story;
  const mrDetail = useApi<{ mergeRequest: MergeRequestDetail }>((need.kind === "review" || need.kind === "pipeline") && mr ? mr : null).data?.mergeRequest;
  const mrIssue = mrDetail?.issue && mr ? mr.replace(/merge_requests\/\d+$/, `issues/${mrDetail.issue.number}`) : null;

  if (done) return <p className="mc-good">{done}</p>;

  if (mode) {
    const path = mode === "changes" ? (need.kind === "plan" ? `${issue}/plan` : `${mrIssue}/request-changes`) : `${issue}/redirect`;
    return (
      <Note
        ask={mode === "redirect" ? "What should it do differently this time?" : "What should change?"}
        submit={mode === "redirect" ? "Try again with this" : "Send"}
        busy={busy}
        onCancel={() => setMode(null)}
        onSend={(note) => void run(path, need.kind === "plan" ? { decision: "changes", note } : { note }, "Sent. The villager is back on it.")}
      />
    );
  }

  return (
    <div className="mc-stack">
      {need.kind === "plan" && (
        <>
          {story?.issue.plan && (
            <div className="mc-book">
              <Markdown source={story.issue.plan} />
            </div>
          )}
          <div className="mc-row">
            <button className="mc-button primary" disabled={busy || !issue} onClick={() => run(`${issue}/plan`, { decision: "approve" }, "Plan approved. Off to work!")}>
              Approve plan
            </button>
            <button className="mc-button" onClick={() => setMode("changes")}>
              Request changes
            </button>
            <button className="mc-button danger" disabled={busy || !issue} onClick={() => run(`${issue}/plan`, { decision: "reject" }, "Plan rejected.")}>
              Reject
            </button>
          </div>
        </>
      )}
      {(need.kind === "review" || need.kind === "pipeline") && (
        <>
          {mrDetail && (
            <div className="mc-book">
              <p className="mc-small">
                {mrDetail.files.length} files changed · {mrDetail.sourceBranch} → {mrDetail.targetBranch}
              </p>
              <Markdown source={mrDetail.description || "_No description._"} />
            </div>
          )}
          <div className="mc-row">
            {need.kind === "pipeline" ? (
              <button className="mc-button primary" disabled={busy} onClick={() => run(need.action.url!, {}, "Pipeline started.")}>
                Run pipeline
              </button>
            ) : (
              <button className="mc-button primary" disabled={busy || !mr} onClick={() => run(`${mr}/merge`, { deleteSourceBranch: true }, "Merged!")}>
                Approve & merge
              </button>
            )}
            {mrIssue && (
              <button className="mc-button" onClick={() => setMode("changes")}>
                Request changes
              </button>
            )}
            {v.href && (
              <a className="mc-button" href={`${v.href}?tab=changes`} target="_blank" rel="noreferrer">
                Read the diff ↗
              </a>
            )}
          </div>
        </>
      )}
      {need.kind === "failed_job" && (
        <div className="mc-row">
          <button className="mc-button primary" disabled={busy} onClick={() => run(need.action.url!, {}, "Retrying.")}>
            Retry
          </button>
          {issue && (
            <button className="mc-button" onClick={() => setMode("redirect")}>
              Retry with an instruction
            </button>
          )}
        </div>
      )}
      {need.kind === "split" && issue && (
        <div className="mc-row">
          <button className="mc-button primary" disabled={busy} onClick={() => run(`${issue}/split`, { approve: true }, "Split approved.")}>
            Approve the split
          </button>
          <button className="mc-button" disabled={busy} onClick={() => run(`${issue}/split`, { approve: false }, "It'll be done as one job.")}>
            Do it as one job
          </button>
        </div>
      )}
      {error && <p className="mc-error">{error}</p>}
    </div>
  );
}

// --- Signs --------------------------------------------------------------------------------

export function SignPanel({ building: b, onClose, onPlan }: { building: WorldBuilding; onClose: () => void; onPlan: () => void }) {
  const h = b.health;
  return (
    <Panel title={`${b.workspace}/${b.slug}`} onClose={onClose}>
      {b.description && <p>{b.description}</p>}
      <ul className="mc-list">
        <li>Branch: {h.defaultBranch ?? "empty repo"}</li>
        {h.lastCommit && (
          <li>
            Last commit: {h.lastCommit.subject} ({timeAgo(h.lastCommit.date)})
          </li>
        )}
        <li>
          {h.openIssues} open issues · {h.openMergeRequests} merge requests · {h.runningJobs} agents working
        </li>
        {h.pipeline && <li>Main's pipeline: {h.pipeline}</li>}
        {b.alarm && <li className="mc-error">{b.alarm}</li>}
      </ul>
      <div className="mc-row">
        <button className="mc-button primary" onClick={onPlan}>
          Plan work here with Jeb
        </button>
        <a className="mc-button" href={`/${b.workspace}/${b.slug}`} target="_blank" rel="noreferrer">
          Open the repo ↗
        </a>
      </div>
    </Panel>
  );
}

// --- Jeb ------------------------------------------------------------------------------------

export function JebPanel({
  world,
  presetRepo,
  onClose,
  onThinking,
  onGoTo,
  onNewRepo,
}: {
  world: WorldState;
  presetRepo: string | null;
  onClose: () => void;
  onThinking: (thinking: boolean) => void;
  onGoTo: (repo: string) => void;
  onNewRepo: () => void;
}) {
  const [open, setOpen] = useState<{ project: string; id: number } | null>(null);
  return (
    <Panel title={open ? "Planning with Jeb" : "Jeb"} onClose={onClose} wide>
      {open ? (
        <JebChat project={open.project} id={open.id} onBack={() => setOpen(null)} onThinking={onThinking} onGoTo={onGoTo} />
      ) : (
        <JebHome world={world} presetRepo={presetRepo} onOpen={(project, id) => setOpen({ project, id })} onNewRepo={onNewRepo} />
      )}
    </Panel>
  );
}

function JebHome({
  world,
  presetRepo,
  onOpen,
  onNewRepo,
}: {
  world: WorldState;
  presetRepo: string | null;
  onOpen: (project: string, id: number) => void;
  onNewRepo: () => void;
}) {
  const bots = useApi<{ bots: Bot[] }>("/api/bots").data?.bots ?? [];
  const repos = world.buildings.filter((b) => b.health.defaultBranch).map((b) => `${b.workspace}/${b.slug}`);
  const [repo, setRepo] = useState(presetRepo && repos.includes(presetRepo) ? presetRepo : (repos[0] ?? ""));
  const [bot, setBot] = useState("");
  const [idea, setIdea] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosenBot = bot || bots.find((b) => b.available)?.username || bots[0]?.username || "";

  async function start(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api<{ workshop: WorkshopDetail }>(`/api/projects/${repo}/workshops`, { body: { idea, bot: chosenBot } });
      onOpen(repo, res.workshop.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Jeb couldn't start");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mc-stack">
      <p className="mc-jeb">
        <strong>&lt;Jeb&gt;</strong> Baa! Tell me what you want to build. I'll read the code, ask you a few questions, and we'll turn it into a plan your villagers can build.
      </p>
      {world.workshops.length > 0 && (
        <div className="mc-stack">
          <p className="mc-small">Plans we're working on:</p>
          {world.workshops.map((w: WorkshopSummary) => (
            <button key={w.id} className="mc-button wide" onClick={() => onOpen(w.project, w.id)}>
              {w.title} · {w.project}
              {w.waiting ? " · Jeb is thinking" : ""}
            </button>
          ))}
        </div>
      )}
      {repos.length === 0 ? (
        <div className="mc-stack">
          <p className="mc-small">There's no repo with code yet. Build one at the empty plot, or push some code to an empty one, so Jeb has something to read.</p>
          <button className="mc-button primary" onClick={onNewRepo}>
            Build a new repo
          </button>
        </div>
      ) : (
        <form className="mc-stack" onSubmit={start}>
          <div className="mc-row">
            <label className="mc-label">
              Which village?
              <select className="mc-input" value={repo} onChange={(e) => setRepo(e.target.value)}>
                {repos.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <label className="mc-label">
              Thinking with
              <select className="mc-input" value={chosenBot} onChange={(e) => setBot(e.target.value)}>
                {bots.map((b) => (
                  <option key={b.id} value={b.username}>
                    {b.username}
                    {b.available ? "" : " (no runner online)"}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="mc-label">
            Your idea
            <textarea className="mc-input" rows={4} value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="e.g. Let merchants export payouts as CSV" />
          </label>
          {error && <p className="mc-error">{error}</p>}
          <div className="mc-row">
            <button className="mc-button primary" disabled={busy || !idea.trim() || !repo}>
              Start planning
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function JebChat({ project, id, onBack, onThinking, onGoTo }: { project: string; id: number; onBack: () => void; onThinking: (t: boolean) => void; onGoTo: (repo: string) => void }) {
  const url = `/api/projects/${project}/workshops/${id}`;
  const { data, error, reload } = useApi<{ workshop: WorkshopDetail }>(url, { pollMs: 1500, poll: (d) => d.workshop.waiting });
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ numbers: number[]; parent: number | null; assignee: string } | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const w = data?.workshop;

  useEffect(() => {
    onThinking(!!w?.waiting);
    return () => onThinking(false);
  }, [w?.waiting, onThinking]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [w?.messageList.length, w?.waiting]);

  async function act(path: string, body: object = {}) {
    setBusy(true);
    try {
      const res = await api<{ workshop: WorkshopDetail; created?: { numbers: number[]; parent: number | null } }>(`${url}/${path}`, { method: "POST", body });
      setActionError(null);
      await reload();
      return res;
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "That didn't work");
      return null;
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p className="mc-error">Couldn't open this plan: {error}</p>;
  if (!w) return <p className="mc-small">Finding Jeb…</p>;

  if (created) {
    return (
      <div className="mc-stack">
        <p className="mc-jeb">
          <strong>&lt;Jeb&gt;</strong> Baa-rilliant! I've written up {created.numbers.length} {created.numbers.length === 1 ? "issue" : "issues"}
          {created.assignee ? ` and handed them to ${created.assignee}` : ""}. Villagers in {project} will pick them up in order.
        </p>
        <div className="mc-row">
          <button className="mc-button primary" onClick={() => onGoTo(project)}>
            Go to {project}
          </button>
          <a className="mc-button" href={`/${project}/issues/${created.parent ?? created.numbers[0]}`} target="_blank" rel="noreferrer">
            See the issues ↗
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="jeb-layout">
      <div className="mc-stack">
        <div className="mc-chat" ref={log}>
          {w.messageList.map((m) => (
            <div key={m.id} className={`mc-line line-${m.role}`}>
              <strong>{m.role === "user" ? "<You>" : m.role === "agent" ? "<Jeb>" : "*"}</strong>{" "}
              {m.role === "agent" ? <Markdown source={m.body} /> : <span>{m.body}</span>}
            </div>
          ))}
          {w.waiting && (
            <div className="mc-line line-system">
              * Jeb is thinking{w.job?.status === "queued" ? ` (${w.job.waitingReason ?? "waiting for a runner"})` : "…"}
            </div>
          )}
        </div>
        {w.status === "active" && !w.proposal && (
          <form
            className="mc-row"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await act("messages", { body: draft })) setDraft("");
            }}
          >
            <input className="mc-input grow" value={draft} onChange={(e) => setDraft(e.target.value)} disabled={w.waiting} placeholder={w.waiting ? "Jeb is thinking…" : "Answer Jeb, or push back"} autoFocus />
            <button className="mc-button" disabled={busy || w.waiting || !draft.trim()}>
              Say
            </button>
          </form>
        )}
        {actionError && <p className="mc-error">{actionError}</p>}
        <div className="mc-row">
          <button className="mc-button" onClick={onBack}>
            Other plans
          </button>
          {w.status === "active" && !w.proposal && (
            <button className="mc-button primary" disabled={busy || w.waiting || w.messageList.length < 2} onClick={() => act("propose")}>
              We're agreed: write the issues
            </button>
          )}
        </div>
      </div>
      <aside className="mc-book">
        {w.proposal && !w.waiting ? (
          <Proposal
            proposal={w.proposal}
            busy={busy}
            onBack={() => act("messages", { body: "Let's keep talking before writing issues." })}
            onCreate={async (issues, assignee) => {
              const res = await act("issues", { issues, parentIssue: true, ...(assignee ? { assignee } : {}) });
              if (res?.created) setCreated({ ...res.created, assignee });
            }}
          />
        ) : (
          <>
            <p className="mc-small">The plan so far · {project}</p>
            {w.plan.trim() ? <Markdown source={w.plan} /> : <p className="mc-small">Jeb writes the plan here as you talk.</p>}
          </>
        )}
      </aside>
    </div>
  );
}

function Proposal({ proposal, busy, onCreate, onBack }: { proposal: ProposedIssue[]; busy: boolean; onCreate: (issues: ProposedIssue[], assignee: string) => void; onBack: () => void }) {
  const bots = useApi<{ bots: Bot[] }>("/api/bots").data?.bots ?? [];
  const [keep, setKeep] = useState<Set<string>>(new Set(proposal.map((p) => p.key)));
  const [titles, setTitles] = useState<Record<string, string>>(Object.fromEntries(proposal.map((p) => [p.key, p.title])));
  const [assignee, setAssignee] = useState("claude-bot");
  const chosen = proposal
    .filter((p) => keep.has(p.key))
    .map((p) => ({ ...p, title: titles[p.key] ?? p.title, dependsOn: p.dependsOn.filter((d) => keep.has(d)) }));

  return (
    <div className="mc-stack">
      <p className="mc-small">Jeb's issues. Untick any you don't want.</p>
      {proposal.map((p, i) => (
        <label key={p.key} className="mc-issue">
          <input
            type="checkbox"
            checked={keep.has(p.key)}
            onChange={(e) => {
              const next = new Set(keep);
              if (e.target.checked) next.add(p.key);
              else next.delete(p.key);
              setKeep(next);
            }}
          />
          <span className="mc-small">{i + 1}.</span>
          <input className="mc-input grow" value={titles[p.key] ?? ""} onChange={(e) => setTitles({ ...titles, [p.key]: e.target.value })} />
        </label>
      ))}
      <label className="mc-label">
        Hand them to
        <select className="mc-input" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
          <option value="">Nobody yet</option>
          {bots.map((b) => (
            <option key={b.id} value={b.username}>
              {b.username}
            </option>
          ))}
        </select>
      </label>
      <div className="mc-row">
        <button className="mc-button primary" disabled={busy || chosen.length === 0 || chosen.some((c) => !c.title.trim())} onClick={() => onCreate(chosen, assignee)}>
          Create {chosen.length} {chosen.length === 1 ? "issue" : "issues"}
        </button>
        <button className="mc-button" disabled={busy} onClick={onBack}>
          Keep talking
        </button>
      </div>
    </div>
  );
}

// --- Map and pause -----------------------------------------------------------------------

export function MapPanel({
  view,
  world,
  onGo,
  onNewRepo,
  onClose,
}: {
  view: {
    buildings: BuildingPlan[];
    bounds: { x: number; z: number; w: number; d: number };
    image: string | null;
    player: { x: number; z: number; yaw: number };
  };
  world: WorldState;
  onGo: (key: string) => void;
  onNewRepo: () => void;
  onClose: () => void;
}) {
  const size = 420;
  const { bounds } = view;
  const scale = size / Math.max(bounds.w, bounds.d);
  const px = (x: number) => (x - bounds.x) * scale;
  const pz = (z: number) => (z - bounds.z) * scale;
  const byKey = new Map(world.buildings.map((b) => [`${b.workspace}/${b.slug}`, b]));
  return (
    <Panel title="Map" onClose={onClose}>
      <svg className="mc-map" viewBox={`0 0 ${size} ${size}`} width="100%" role="img" aria-label="Village map">
        <rect width={size} height={size} fill="#5f9e3a" />
        {view.image && <image href={view.image} width={size} height={size} preserveAspectRatio="none" className="mc-map-land" />}
        {view.buildings.map((b) => {
          const data = byKey.get(b.key);
          const hands = data?.villagers.filter((v) => v.mood === "hand_up").length ?? 0;
          return (
            <g key={b.key} className="mc-map-building" onClick={() => onGo(b.key)}>
              <rect
                x={px(b.rect.x)}
                y={pz(b.rect.z)}
                width={b.rect.w * scale}
                height={b.rect.d * scale}
                fill={b.kind === "jeb" ? "#d9b35b" : b.kind === "lot" ? "#7a5636" : "#9c7342"}
                stroke="#2a1f10"
                strokeWidth={2}
                strokeDasharray={b.kind === "lot" ? "4 3" : undefined}
              />
              <text x={px(b.rect.x + b.rect.w / 2)} y={pz(b.rect.z + b.rect.d / 2)} textAnchor="middle" dominantBaseline="middle">
                {b.kind === "jeb" ? "Jeb" : b.kind === "lot" ? "+ new" : (b.key.split("/")[1] ?? b.key)}
              </text>
              {(hands > 0 || data?.alarm) && (
                <text x={px(b.rect.x + b.rect.w) - 6} y={pz(b.rect.z) + 12} textAnchor="end" className="mc-map-alert">
                  !
                </text>
              )}
            </g>
          );
        })}
        <polygon
          points="0,-9 6,7 0,3 -6,7"
          fill="#ffffff"
          stroke="#000"
          transform={`translate(${px(view.player.x)} ${pz(view.player.z)}) rotate(${(-view.player.yaw * 180) / Math.PI})`}
        />
      </svg>
      <div className="mc-stack">
        {view.buildings
          .filter((b) => b.kind !== "lot")
          .map((b) => (
            <button key={b.key} className="mc-button wide" onClick={() => onGo(b.key)}>
              {b.kind === "jeb" ? "Jeb's Planning Hall" : b.key}
            </button>
          ))}
        <button className="mc-button wide primary" onClick={onNewRepo}>
          Build a new repo
        </button>
      </div>
    </Panel>
  );
}

export function PauseMenu({
  onResume,
  onMap,
  sensitivity,
  onSensitivity,
  firstTime,
  onFreeLook,
}: {
  onResume: () => void;
  onMap: () => void;
  sensitivity: number;
  onSensitivity: (n: number) => void;
  firstTime: boolean;
  onFreeLook: () => void;
}) {
  return (
    <div className="mc-overlay pause">
      <section className="mc-menu" role="dialog" aria-label="Game menu">
        <h1>{firstTime ? "Cohort Village" : "Paused"}</h1>
        {firstTime && <p className="mc-small">Each building is a repo. Villagers at desks are agents working; a raised hand means they need you. Jeb, in the hall, helps you plan.</p>}
        <button className="mc-button wide primary" onClick={onResume} autoFocus>
          {firstTime ? "Enter the village" : "Back to the village"}
        </button>
        <button className="mc-button wide" onClick={onFreeLook}>
          Look around without capturing the mouse
        </button>
        <button className="mc-button wide" onClick={onMap}>
          Map
        </button>
        <a className="mc-button wide" href="/">
          Classic view
        </a>
        <label className="mc-label">
          Mouse sensitivity
          <input type="range" min={0.0008} max={0.006} step={0.0002} value={sensitivity} onChange={(e) => onSensitivity(Number(e.target.value))} />
        </label>
        <p className="mc-small">WASD move · Space jump · Shift sprint · E or right-click talk · M map · Esc pause</p>
      </section>
    </div>
  );
}

// Lowercase, dashes for spaces: "Bookshelf API" → "bookshelf-api".
export const slugify = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, "-")
    .replace(/^[^a-z0-9]+|-+$/g, "")
    .replace(/\.\.+/g, ".")
    .slice(0, 64);

const NEW_WORKSPACE = "+new";

// Building a new repo on the empty plot: pick (or make) a workspace, name it, and it's built.
export function NewRepoPanel({ onClose, onCreated, onGoTo }: { onClose: () => void; onCreated: (key: string) => Promise<void>; onGoTo: (key: string) => void }) {
  const workspaces = useApi<{ workspaces: WorkspaceWithProjects[] }>("/api/workspaces").data?.workspaces;
  const [workspace, setWorkspace] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [readme, setReadme] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Project | null>(null);

  // With no workspaces yet, start by making one.
  const chosen = workspace || (workspaces && workspaces.length === 0 ? NEW_WORKSPACE : (workspaces?.[0]?.slug ?? ""));
  const making = chosen === NEW_WORKSPACE;
  const workspaceSlug = making ? slugify(workspaceName) : chosen;
  const slug = slugify(name);

  async function build(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (making) await api("/api/workspaces", { body: { name: workspaceName.trim(), slug: workspaceSlug } });
      const res = await api<{ project: Project }>(`/api/workspaces/${workspaceSlug}/projects`, {
        body: { name: name.trim(), slug, description: description.trim(), initReadme: readme },
      });
      setCreated(res.project);
      await onCreated(`${workspaceSlug}/${slug}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't build it");
    } finally {
      setBusy(false);
    }
  }

  if (created) {
    const key = `${created.workspace}/${created.slug}`;
    const url = `${location.origin}${created.clonePath}`;
    return (
      <Panel title="Built!" onClose={onClose}>
        <div className="mc-stack">
          <p>
            <strong>{key}</strong> has a house in the village now.
          </p>
          {created.defaultBranch ? (
            <p className="mc-small">It starts with a README, so you can plan work with Jeb right away. Clone it with:</p>
          ) : (
            <p className="mc-small">It's empty. Push your code to it, then plan work with Jeb:</p>
          )}
          <pre className="mc-code">
            {created.defaultBranch
              ? `git clone ${url}`
              : `cd your-project
git remote add origin ${url}
git push -u origin main`}
          </pre>
          <div className="mc-row">
            <button className="mc-button primary" onClick={() => onGoTo(key)} autoFocus>
              Go to {created.slug}
            </button>
            <button className="mc-button" onClick={onClose}>
              Stay here
            </button>
          </div>
        </div>
      </Panel>
    );
  }

  return (
    <Panel title="Build a new repo" onClose={onClose}>
      <form className="mc-stack" onSubmit={build}>
        <p className="mc-small">Every repo gets a house. Agents working on it sit at its desks.</p>
        <label className="mc-label">
          Workspace
          <select className="mc-input" value={chosen} onChange={(e) => setWorkspace(e.target.value)} disabled={!workspaces}>
            {workspaces?.map((w) => (
              <option key={w.slug} value={w.slug}>
                {w.name} ({w.slug})
              </option>
            ))}
            <option value={NEW_WORKSPACE}>New workspace…</option>
          </select>
        </label>
        {making && (
          <label className="mc-label">
            Workspace name
            <input className="mc-input" value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} placeholder="e.g. Demo" required autoFocus />
          </label>
        )}
        <label className="mc-label">
          Repo name
          <input className="mc-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bookshelf" required autoFocus={!making} />
        </label>
        {(slug || workspaceSlug) && (
          <p className="mc-small">
            Address: {workspaceSlug || "…"}/{slug || "…"}
          </p>
        )}
        <label className="mc-label">
          Description (optional)
          <input className="mc-input" value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label className="mc-check">
          <input type="checkbox" checked={readme} onChange={(e) => setReadme(e.target.checked)} />
          Start with a README. Leave unchecked to push existing code.
        </label>
        {error && <p className="mc-error">{error}</p>}
        <div className="mc-row">
          <button className="mc-button primary" type="submit" disabled={busy || !slug || !workspaceSlug}>
            {busy ? "Building…" : "Build it"}
          </button>
          <button className="mc-button" type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Panel>
  );
}
