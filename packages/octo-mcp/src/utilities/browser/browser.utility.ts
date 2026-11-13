import { spawn } from 'node:child_process';

/**
 * Opens pages in the user's browser.
 */
export class BrowserUtility {
  /**
   * Opens `url`, ignoring a machine with no browser to open it in.
   */
  static open(url: string): void {
    const [command, ...commandArguments] =
      process.platform === 'darwin'
        ? ['open', url]
        : process.platform === 'win32'
          ? ['cmd', '/c', 'start', '', url]
          : ['xdg-open', url];
    spawn(command, commandArguments, { detached: true, stdio: 'ignore' })
      .on('error', () => undefined)
      .unref();
  }
}
