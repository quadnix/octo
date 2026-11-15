/**
 * How `nx release` versions `@quadnix/octo-mcp`: as every package, plus its `server.json`, so the release
 * commit carries the version the MCP Registry reads. CommonJS, because nx loads it with `require`.
 *
 * Usage: `release.version.versionActions` in `packages/octo-mcp/package.json`.
 */

const { afterAllProjectsVersioned, default: JsVersionActions } = require('@nx/js/src/release/version-actions');

/**
 * The version actions of `@quadnix/octo-mcp`: those of every JavaScript package, plus `server.json`.
 */
class McpVersionActions extends JsVersionActions {
  /**
   * Writes `newVersion` into the package's manifest and its `server.json`.
   */
  async updateProjectVersion(tree, newVersion) {
    const logs = await super.updateProjectVersion(tree, newVersion);

    // Write the version into server.json, wherever it names one.
    const serverPath = `${this.projectGraphNode.data.root}/server.json`;
    const server = tree.read(serverPath, 'utf-8');
    tree.write(serverPath, server.replaceAll(/"version": "[^"]*"/g, `"version": "${newVersion}"`));

    return [...logs, `✍️  New version ${newVersion} written to manifest: ${serverPath}`];
  }
}

module.exports = { afterAllProjectsVersioned, default: McpVersionActions };
