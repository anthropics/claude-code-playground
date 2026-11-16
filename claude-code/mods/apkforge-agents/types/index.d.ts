export type TaskStatus = 'running' | 'done' | 'failed'

/** One `opencode run` launched from Bash or PowerShell. */
export type OcTask = {
  id: string
  bgId?: string
  title: string
  model: string
  logPath?: string
  status: TaskStatus
  exitCode?: number
  startedAt: number
  endedAt?: number
  lastLine?: string
  lines: number
}

/** One subagent spawned with the Agent tool. */
export type SubAgent = {
  id: string
  agentId?: string
  type: string
  description: string
  model?: string
  status: TaskStatus
  startedAt: number
  endedAt?: number
}

/**
 * One shell command (Bash/PowerShell, not `opencode run`) or Monitor that
 * Claude ran itself. Foreground commands are kept only while they run or when
 * they lasted long enough to matter.
 */
export type ShellTask = {
  id: string
  bgId?: string
  kind: 'shell' | 'monitor'
  background: boolean
  title: string
  outputPath?: string
  status: TaskStatus | 'stopped'
  exitCode?: number
  startedAt: number
  endedAt?: number
  /** A monitor's deadline, the yardstick of its bar. */
  expectedMs?: number
  lastLine?: string
  /** Output lines (shell) or events received (monitor). */
  events: number
}

/** The pane's own choices: whether the finished runs are folded away. */
export type PanelPrefs = { doneCollapsed: boolean }

/** What `harness_model list` of dawa-tools reported for opencode. */
export type HarnessInfo = { inUse?: string; models: string[] }

declare module 'claude-code' {
  interface PluginState {
    'apkforge-agents': {
      tasks: OcTask[]
      agents: SubAgent[]
      shells: ShellTask[]
      now: number
      harness: HarnessInfo
      panel: PanelPrefs
    }
  }
}
