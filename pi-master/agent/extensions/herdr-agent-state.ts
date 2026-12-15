// installed by herdr
// managed by herdr; reinstalling or updating the integration overwrites this file.
// add custom hooks/plugins beside this file instead of editing it.
// HERDR_INTEGRATION_ID=pi
// HERDR_INTEGRATION_VERSION=9
// @ts-nocheck

import net from "node:net";
import path from "node:path";
import fs from "node:fs";

const HERDR_ENV = process.env.HERDR_ENV;
const socketPath = process.env.HERDR_SOCKET_PATH;
const socketEndpoint =
  process.platform === "win32" && socketPath ? `\\\\.\\pipe\\${socketPath}` : socketPath;
const paneId = process.env.HERDR_PANE_ID;
const source = "herdr:pi";

function enabled() {
  return HERDR_ENV === "1" && !!socketPath && !!paneId;
}

function sendRequestAttempt(request: unknown, timeoutMs: number): Promise<boolean> {
  if (!enabled()) {
    return Promise.resolve(true);
  }

  return new Promise((resolve) => {
    let done = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const finish = (delivered: boolean) => {
      if (done) return;
      done = true;
      if (timeout) {
        clearTimeout(timeout);
      }
      socket.destroy();
      resolve(delivered);
    };

    const socket = net.createConnection(socketEndpoint!);
    socket.on("error", () => finish(false));
    socket.on("connect", () => socket.write(`${JSON.stringify(request)}\n`));
    socket.on("data", () => finish(true));
    socket.on("end", () => finish(false));
    timeout = setTimeout(() => finish(false), timeoutMs);
    timeout.unref?.();
  });
}

async function sendRequest(request: unknown): Promise<void> {
  if (await sendRequestAttempt(request, 500)) {
    return;
  }
  await sendRequestAttempt(request, 1500);
}

type AgentState = "working" | "blocked" | "idle";

type QueuedState = {
  state: AgentState;
  message?: string;
  seq: number;
};

let reportSeq = Date.now() * 1000;
let currentAgentSessionId: string | undefined;
let currentAgentSessionPath: string | undefined;
let hostWorkspace: string | undefined;

// The pane cwd is the host workspace recorded by Herdr, not process.cwd()
// inside the devcontainer. Ask the same socket used for reports, but do not
// block session startup indefinitely when the relay is unavailable.
function readHostWorkspace(): Promise<string | undefined> {
  return new Promise((resolve) => {
    if (!enabled()) return resolve(undefined);
    const socket = net.createConnection(socketEndpoint!);
    let done = false;
    let response = "";
    const finish = (cwd?: string) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(cwd);
    };
    const timeout = setTimeout(() => finish(), 1000);
    timeout.unref?.();
    socket.on("error", () => finish());
    socket.on("connect", () => socket.write(`${JSON.stringify({
      id: `herdr:pi:host-workspace:${Date.now()}`,
      method: "pane.get",
      params: { pane_id: paneId },
    })}\n`));
    socket.on("data", (chunk) => {
      response += chunk.toString();
      if (response.length > 65536) return finish();
      const end = response.indexOf("\n");
      if (end < 0) return;
      try {
        const cwd = JSON.parse(response.slice(0, end))?.result?.pane?.cwd;
        finish(typeof cwd === "string" && path.posix.isAbsolute(cwd) ? cwd : undefined);
      } catch { finish(); }
    });
    socket.on("end", () => finish());
  });
}

// This fleet mounts <host workspace>/.devcontainer/pi at /home/vscode/.pi.
// Check that the same tree is reachable via the container's workspace mount;
// if this layout differs, preserve the original container path rather than
// publishing a guessed host path. Empty new sessions may not exist yet.
export function hostSessionPath(file: string, workspace: string): string | undefined {
  const containerRoot = "/home/vscode/.pi";
  const relative = path.posix.relative(containerRoot, file);
  if (!relative.startsWith("agent/sessions/") || relative.startsWith("..") ||
      path.posix.normalize(file) !== file || !file.endsWith(".jsonl") ||
      !path.posix.isAbsolute(workspace)) return undefined;
  const workspaceMount = path.posix.join("/workspaces", path.posix.basename(workspace), ".devcontainer/pi");
  try {
    const mounted = fs.statSync(containerRoot);
    const workspaceDir = fs.statSync(workspaceMount);
    if (mounted.dev !== workspaceDir.dev || mounted.ino !== workspaceDir.ino ||
        !fs.statSync(file).isFile()) return undefined;
  } catch { return undefined; }
  return path.posix.join(workspace, ".devcontainer/pi", relative);
}

function nextReportSeq(): number {
  reportSeq += 1;
  return reportSeq;
}

async function updateSessionRef(ctx: any): Promise<void> {
  try {
    const file = ctx?.sessionManager?.getSessionFile?.();
    if (!hostWorkspace) hostWorkspace = await readHostWorkspace();
    currentAgentSessionPath =
      typeof file === "string" &&
      (path.posix.isAbsolute(file) || path.win32.isAbsolute(file))
        ? hostWorkspace && hostSessionPath(file, hostWorkspace) || file
        : undefined;
  } catch {
    currentAgentSessionPath = undefined;
  }

  try {
    const id = ctx?.sessionManager?.getSessionId?.();
    currentAgentSessionId = typeof id === "string" && id.length > 0 ? id : undefined;
  } catch {
    currentAgentSessionId = undefined;
  }
}

function withSessionRef(params: Record<string, unknown>): Record<string, unknown> {
  if (currentAgentSessionPath) {
    return { ...params, agent_session_path: currentAgentSessionPath };
  }
  if (currentAgentSessionId) {
    return { ...params, agent_session_id: currentAgentSessionId };
  }
  return params;
}

function currentSessionRef(): Record<string, unknown> | undefined {
  if (currentAgentSessionPath) {
    return { agent_session_path: currentAgentSessionPath };
  }
  if (currentAgentSessionId) {
    return { agent_session_id: currentAgentSessionId };
  }
  return undefined;
}

// Herdr invokes this command on the host after restoring the pane. The
// devcontainer wrapper puts Pi back inside the project container, where the
// session ID resolves without exposing the host-side transcript path to Pi.
function resumeArgv(): string[] | undefined {
  const id = currentAgentSessionId;
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
    return undefined;
  return ["herdr-devcontainer-status", "exec", "pi", "--session", id];
}

function reportSession(sessionStartSource?: string): Promise<void> {
  const sessionRef = currentSessionRef();
  if (!sessionRef) {
    return Promise.resolve();
  }

  return sendRequest({
    id: `${source}:session:${Date.now()}:${Math.random().toString(36).slice(2)}`,
    method: "pane.report_agent_session",
    params: {
      pane_id: paneId,
      source,
      agent: "pi",
      seq: nextReportSeq(),
      session_start_source: sessionStartSource,
      resume_argv: resumeArgv(),
      ...sessionRef,
    },
  });
}

function sendState(state: AgentState, message?: string, seq = nextReportSeq()): Promise<void> {
  return sendRequest({
    id: `${source}:${Date.now()}:${Math.random().toString(36).slice(2)}`,
    method: "pane.report_agent",
    params: withSessionRef({
      pane_id: paneId,
      source,
      agent: "pi",
      state,
      message,
      seq,
      resume_argv: resumeArgv(),
    }),
  });
}

let sendInFlight = false;
let queuedState: QueuedState | undefined;

function queueState(state: AgentState, message?: string): void {
  queuedState = { state, message, seq: nextReportSeq() };
  if (!sendInFlight) {
    void drainStateQueue();
  }
}

async function drainStateQueue(): Promise<void> {
  if (sendInFlight) {
    return;
  }

  sendInFlight = true;
  try {
    while (queuedState) {
      const next = queuedState;
      queuedState = undefined;
      await sendState(next.state, next.message, next.seq);
    }
  } finally {
    sendInFlight = false;
    if (queuedState) {
      void drainStateQueue();
    }
  }
}

export default function (pi) {
  if (!enabled()) {
    return;
  }

  let agentActive = false;
  let blockedCount = 0;
  let blockedMessage: string | undefined;
  let lastState: AgentState | undefined;
  let lastMessage: string | undefined;
  let rootSession = false;

  function desiredState() {
    if (blockedCount > 0) {
      return { state: "blocked" as const, message: blockedMessage };
    }
    if (agentActive) {
      return { state: "working" as const, message: undefined };
    }
    return { state: "idle" as const, message: undefined };
  }

  function publishState(force = false) {
    const next = desiredState();
    if (!force && next.state === lastState && next.message === lastMessage) {
      return;
    }
    lastState = next.state;
    lastMessage = next.message;
    queueState(next.state, next.message);
  }

  pi.events.on("herdr:blocked", (data) => {
    if (!rootSession) {
      return;
    }
    if (!data?.active) {
      blockedCount = Math.max(0, blockedCount - 1);
      if (blockedCount === 0) {
        blockedMessage = undefined;
      }
      publishState();
      return;
    }

    blockedCount += 1;
    blockedMessage = data.label;
    publishState();
  });

  pi.on("session_start", async (event, ctx) => {
    // TUI only: RPC/JSON/print modes are headless (no PTY herdr can display),
    // and RPC still reports hasUI=true, so mode is the reliable gate.
    if (ctx?.mode !== "tui") {
      return;
    }
    rootSession = true;
    await updateSessionRef(ctx);
    await reportSession(event?.reason);
    // A reload can replace this extension mid-run without emitting another agent_start.
    agentActive = ctx?.isIdle?.() === false;
    publishState(true);
  });

  pi.on("agent_start", async (_event, ctx) => {
    if (!rootSession) {
      return;
    }
    await updateSessionRef(ctx);
    await reportSession();
    agentActive = true;
    publishState();
  });

  pi.on("agent_settled", (_event, ctx) => {
    if (!rootSession || ctx?.isIdle?.() !== true) {
      return;
    }

    agentActive = false;
    publishState();
  });
}
