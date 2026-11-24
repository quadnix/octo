import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Journey } from './journey.type.js';

/**
 * The folders a journey runs in, and the octo commands that bring one to where the user stands.
 */
export class JourneyDirectoryUtility {
  static readonly JOURNEYS_DIRECTORY = dirname(fileURLToPath(import.meta.url));

  static readonly PACKAGES = ['octo', 'octo-aws-cdk', 'octo-build', 'octo-event-listeners'];

  static readonly ROOT_DIRECTORY = resolve(this.JOURNEYS_DIRECTORY, '..', '..', '..', '..');

  /**
   * A new folder outside the repository holding the journey's fixture, with octo installed as the journey says, and
   * its setup commands run.
   */
  static async createWorkDirectory(journey: Journey): Promise<string> {
    const workDirectory = mkdtempSync(join(tmpdir(), `octo-journey-${journey.id}-`));
    cpSync(join(this.JOURNEYS_DIRECTORY, journey.fixture), workDirectory, { recursive: true });
    if (!existsSync(join(workDirectory, 'package.json'))) {
      writeFileSync(join(workDirectory, 'package.json'), JSON.stringify({ private: true, type: 'module' }, null, 2));
    }

    // Install octo the way the journey says.
    if (journey.install === 'repository') {
      mkdirSync(join(workDirectory, 'node_modules', '@quadnix'), { recursive: true });
      for (const name of this.PACKAGES) {
        symlinkSync(join(this.ROOT_DIRECTORY, 'packages', name), join(workDirectory, 'node_modules', '@quadnix', name));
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
      await this.runOcto(workDirectory, args);
    }
    return workDirectory;
  }

  /**
   * The environment an agent and its commands run in: no AWS credentials, so nothing reaches a real account.
   */
  static environment(): NodeJS.ProcessEnv {
    const environment = { ...process.env };
    for (const key of Object.keys(environment).filter((key) => key.startsWith('AWS_'))) {
      delete environment[key];
    }
    environment.AWS_CONFIG_FILE = '/nonexistent/aws-config';
    environment.AWS_SHARED_CREDENTIALS_FILE = '/nonexistent/aws-credentials';
    return environment;
  }

  /**
   * Runs one command of the repository's octo CLI in the work directory, whatever its exit code.
   */
  static runOcto(workDirectory: string, args: string[]): Promise<void> {
    const cli = join(this.ROOT_DIRECTORY, 'packages', 'octo-build', 'dist', 'index.js');
    return new Promise((resolveRun) => {
      const child = spawn(process.execPath, [cli, ...args], {
        cwd: workDirectory,
        env: this.environment(),
        stdio: 'ignore',
      });
      const timer = setTimeout(() => child.kill('SIGTERM'), 2 * 60 * 1000);
      child.on('close', () => {
        clearTimeout(timer);
        resolveRun();
      });
    });
  }
}
