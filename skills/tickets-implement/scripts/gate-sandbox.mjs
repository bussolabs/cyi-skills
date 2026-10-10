import {existsSync, realpathSync} from 'node:fs'
import {userInfo} from 'node:os'
import {dirname, join} from 'node:path'

/** Checks are executable repository input: give them neither network nor session credentials. */
export function gateSandbox(command, runner, cwd = process.cwd()) {
  const workspace = realpathSync(cwd)
  if (workspace === '/') throw new Error('The filesystem root cannot be a gate workspace')
  const home = userInfo().homedir
  const args = ['--die-with-parent', '--new-session', '--unshare-all', '--clearenv']
  for (const directory of ['/usr', '/bin', '/lib', '/lib64']) {
    if (existsSync(directory)) args.push('--ro-bind', directory, directory)
  }
  args.push('--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp')
  args.push('--bind', workspace, workspace, '--chdir', workspace)
  if (existsSync(join(workspace, '.git'))) {
    args.push('--ro-bind', join(workspace, '.git'), join(workspace, '.git'))
  }
  args.push('--setenv', 'HOME', '/tmp', '--setenv', 'TMPDIR', '/tmp', '--setenv', 'PATH', '/toolchain:/usr/local/bin:/usr/bin:/bin')
  if (runner.length) {
    if (runner.join(' ') !== 'mise exec --') throw new Error('Only the managed mise runner is supported')
    const mise = [join(home, '.local/bin/mise'), '/usr/local/bin/mise', '/usr/bin/mise'].find(existsSync)
    const installs = join(home, '.local/share/mise/installs')
    if (!mise || !existsSync(installs)) throw new Error('Preinstalled mise and runtimes are required for offline gates')
    args.push('--ro-bind', realpathSync(mise), '/toolchain/mise', '--ro-bind', installs, installs)
    args.push('--setenv', 'MISE_DATA_DIR', dirname(installs), '--setenv', 'MISE_CACHE_DIR', '/tmp/mise-cache',
      '--setenv', 'MISE_CONFIG_DIR', '/tmp/mise-config', '--setenv', 'MISE_TRUSTED_CONFIG_PATHS', workspace)
  }
  args.push('--', ...runner, '/bin/sh', '-c', command)
  return {cmd: '/usr/bin/bwrap', args, env: {PATH: '/usr/bin:/bin'}}
}
