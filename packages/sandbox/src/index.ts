import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type Language = 'node' | 'python' | 'shell';

export interface RunOptions {
  language?: Language;
  timeoutMs?: number;
  env?: Record<string, string>;
  /** Data piped to the program's stdin. */
  stdin?: string;
}

export interface SandboxResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
}

export interface Sandbox {
  run(code: string, opts?: RunOptions): Promise<SandboxResult>;
}

function ext(lang: Language): string {
  return lang === 'python' ? 'py' : lang === 'shell' ? 'sh' : 'js';
}

function interp(lang: Language): string {
  return lang === 'python' ? 'python3' : lang === 'shell' ? 'sh' : 'node';
}

function collect(
  cmd: string,
  args: string[],
  stdinData: string,
  timeoutMs: number,
  env?: Record<string, string>,
): Promise<SandboxResult> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      // Default to clean, uncolored output so captured text is deterministic
      // regardless of the host's FORCE_COLOR; caller-supplied env still wins.
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ stdout, stderr: stderr + String(err), exitCode: null, timedOut });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, exitCode: code, timedOut });
    });

    child.stdin.write(stdinData);
    child.stdin.end();
  });
}

// Write the program to a throwaway temp dir; returns { dir, file } and a cleanup fn.
function stage(code: string, lang: Language): { dir: string; file: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'rein-sbx-'));
  const file = join(dir, `code.${ext(lang)}`);
  writeFileSync(file, code);
  return { dir, file, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/**
 * Runs code as a child process on the host. Convenient for trusted code and
 * local dev — it is NOT a security boundary. For untrusted code use
 * {@link DockerSandbox} (or stronger, e.g. gVisor / a microVM).
 */
export class LocalSandbox implements Sandbox {
  async run(code: string, opts: RunOptions = {}): Promise<SandboxResult> {
    const lang = opts.language ?? 'node';
    const { file, cleanup } = stage(code, lang);
    try {
      return await collect(interp(lang), [file], opts.stdin ?? '', opts.timeoutMs ?? 5000, opts.env);
    } finally {
      cleanup();
    }
  }
}

export interface DockerOptions {
  image?: string;
  memory?: string;
  cpus?: string;
  pidsLimit?: number;
}

/** True if a Docker daemon is reachable. Used to skip Docker-only tests. */
export async function dockerAvailable(): Promise<boolean> {
  const res = await collect('docker', ['version', '--format', '{{.Server.Version}}'], '', 5000);
  return res.exitCode === 0;
}

/**
 * Runs code inside a hardened, throwaway container: no network, all
 * capabilities dropped, no new privileges, read-only root fs, a tmpfs /tmp,
 * and cpu/memory/pids limits. The program is mounted read-only. This is a real
 * isolation boundary for most threat models — though a container is still not
 * as strong as a VM.
 */
export class DockerSandbox implements Sandbox {
  private image: string;
  private memory: string;
  private cpus: string;
  private pidsLimit: number;

  constructor(opts: DockerOptions = {}) {
    this.image = opts.image ?? 'node:24-slim';
    this.memory = opts.memory ?? '256m';
    this.cpus = opts.cpus ?? '1';
    this.pidsLimit = opts.pidsLimit ?? 128;
  }

  async run(code: string, opts: RunOptions = {}): Promise<SandboxResult> {
    const lang = opts.language ?? 'node';
    const { file, cleanup } = stage(code, lang);
    const guest = `/sandbox/code.${ext(lang)}`;
    const args = [
      'run',
      '--rm',
      '-i',
      '--network',
      'none',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges',
      '--read-only',
      '--tmpfs',
      '/tmp:rw,size=64m',
      '--pids-limit',
      String(this.pidsLimit),
      '--memory',
      this.memory,
      '--cpus',
      this.cpus,
      '-v',
      `${file}:${guest}:ro`,
      this.image,
      interp(lang),
      guest,
    ];
    try {
      return await collect('docker', args, opts.stdin ?? '', opts.timeoutMs ?? 15000, opts.env);
    } finally {
      cleanup();
    }
  }
}
