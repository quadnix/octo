import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ProcessUtility } from '../process/process.utility.js';
import type { Journey } from './journey.type.js';

/**
 * The folders a journey runs in, and the octo commands that bring one to where the user stands.
 */
export class JourneyDirectoryUtility {
  static readonly JOURNEYS_DIRECTORY = dirname(fileURLToPath(import.meta.url));

  static readonly PACKAGES = ['octo', 'octo-aws-cdk', 'octo-build', 'octo-event-listeners'];

  static readonly ROOT_DIRECTORY = resolve(this.JOURNEYS_DIRECTORY, '..', '..', '..', '..');

  /**
   * Builds the project's own code in the work directory, from its `tsconfig.json` into the `dist/` its definition
   * imports, as `npm run build` does in a project. What the compiler prints goes to stderr.
   */
  static buildProject(workDirectory: string): void {
    // eslint-disable-next-line spellcheck/spell-checker
    const compiler = createRequire(import.meta.url).resolve('typescript/bin/tsc');
    execFileSync(process.execPath, [compiler, '-p', 'tsconfig.json'], { cwd: workDirectory, stdio: ['ignore', 2, 2] });
  }

  /**
   * The folder outside the repository that sessions of concurrent `slot` run in, emptied and filled with the journey's
   * fixture, with octo installed as the journey says, and its setup commands run. A slot's path never changes, so
   * consecutive sessions in it share Claude Code's prompt cache, whose system prompt names the folder; two sessions
   * must never hold one slot at once.
   */
  static async createWorkDirectory(journey: Journey, slot: number): Promise<string> {
    const workDirectory = join(tmpdir(), `octo-journey-${slot}`);
    rmSync(workDirectory, { force: true, recursive: true });
    mkdirSync(workDirectory);
    cpSync(join(this.JOURNEYS_DIRECTORY, journey.fixture), workDirectory, { recursive: true });
    if (!existsSync(join(workDirectory, 'package.json'))) {
      writeFileSync(join(workDirectory, 'package.json'), JSON.stringify({ private: true, type: 'module' }, null, 2));
    }

    // Install octo the way the journey says.
    if (journey.install === 'repository') {
      this.linkRepositoryPackages(workDirectory);
      if (existsSync(join(workDirectory, 'tsconfig.json'))) {
        this.buildProject(workDirectory);
      }
    } else if (journey.install === 'manifest') {
      const manifest = JSON.parse(readFileSync(join(workDirectory, 'package.json'), 'utf8')) as {
        dependencies?: { [name: string]: string };
      };
      for (const [name, version] of Object.entries(manifest.dependencies ?? {}).filter(([name]) =>
        name.startsWith('@quadnix/'),
      )) {
        mkdirSync(join(workDirectory, 'node_modules', name), { recursive: true });
        writeFileSync(join(workDirectory, 'node_modules', name, 'package.json'), JSON.stringify({ name, version }));
      }
    }

    // Bring it to where the user stands.
    for (const args of journey.setup ?? []) {
      await this.runOcto(workDirectory, args, 2 * 60 * 1000);
    }
    return workDirectory;
  }

  /**
   * The environment an agent and its commands run in: no AWS credentials, so nothing reaches a real account, and a
   * prompt cache kept 5 minutes, since a session ends within minutes and Claude Code's 1-hour cache costs more to write.
   */
  static environment(): NodeJS.ProcessEnv {
    const environment = { ...process.env };
    for (const key of Object.keys(environment).filter((key) => key.startsWith('AWS_'))) {
      delete environment[key];
    }
    environment.AWS_CONFIG_FILE = '/nonexistent/aws-config';
    environment.AWS_SHARED_CREDENTIALS_FILE = '/nonexistent/aws-credentials';
    environment.CLAUDE_CODE_PROMPT_CACHE_TTL = '5m';
    return environment;
  }

  /**
   * Links the repository's octo packages into the work directory's `node_modules`.
   */
  static linkRepositoryPackages(workDirectory: string): void {
    mkdirSync(join(workDirectory, 'node_modules', '@quadnix'), { recursive: true });
    for (const name of this.PACKAGES) {
      symlinkSync(join(this.ROOT_DIRECTORY, 'packages', name), join(workDirectory, 'node_modules', '@quadnix', name));
    }
  }

  /**
   * Runs one command of the repository's octo CLI in the work directory, whatever its exit code, stopping it after
   * `timeoutMs` when given.
   */
  static runOcto(workDirectory: string, args: string[], timeoutMs?: number): ReturnType<typeof ProcessUtility.run> {
    const cli = join(this.ROOT_DIRECTORY, 'packages', 'octo-build', 'dist', 'index.js');
    return ProcessUtility.run(process.execPath, [cli, ...args], {
      cwd: workDirectory,
      env: this.environment(),
      timeoutMs,
    });
  }
}
