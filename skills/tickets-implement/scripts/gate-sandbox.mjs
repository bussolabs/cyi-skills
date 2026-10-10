import {existsSync, realpathSync} from 'node:fs'
import {join} from 'node:path'

/**
 * The wrapper a check runs under: the `--runner` value when given (empty = none), else the
 * CLOSEYOURIT_GATE_RUNNER variable of the host, else none. Hosts whose toolchains need a wrapper set it.
 */
export function resolveRunner(cliValue, env = process.env) {
  const raw = cliValue === undefined ? env.CLOSEYOURIT_GATE_RUNNER ?? '' : cliValue
  const trimmed = raw.trim()
  return trimmed === '' ? [] : trimmed.split(/\s+/)
}

/**
 * Checks are executable repository input: give them neither network nor session credentials.
 * The runner, when set, runs as given inside the sandbox, with no special case for any tool.
 */
export function gateSandbox(command, runner, cwd = process.cwd()) {
  const workspace = realpathSync(cwd)
  if (workspace === '/') throw new Error('The filesystem root cannot be a gate workspace')
  const args = ['--die-with-parent', '--new-session', '--unshare-all', '--clearenv']
  for (const directory of ['/usr', '/bin', '/lib', '/lib64']) {
    if (existsSync(directory)) args.push('--ro-bind', directory, directory)
  }
  args.push('--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp')
  args.push('--bind', workspace, workspace, '--chdir', workspace)
  if (existsSync(join(workspace, '.git'))) {
    args.push('--ro-bind', join(workspace, '.git'), join(workspace, '.git'))
  }
  args.push('--setenv', 'HOME', '/tmp', '--setenv', 'TMPDIR', '/tmp', '--setenv', 'PATH', '/usr/local/bin:/usr/bin:/bin')
  args.push('--', ...runner, '/bin/sh', '-c', command)
  return {cmd: '/usr/bin/bwrap', args, env: {PATH: '/usr/bin:/bin'}}
}
