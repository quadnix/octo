/**
 * How `nx release` versions `@quadnix/octo-mcp`: as every package, plus its `server.json`, so the release
 * commit carries the version the MCP Registry reads. CommonJS, because nx loads it with `require`.
 *
 * Usage: `release.version.versionActions` in `packages/octo-mcp/package.json`.
 */

const { afterAllProjectsVersioned, default: JsVersionActions } = require('@nx/js/src/release/version-actions');

class McpVersionActions extends JsVersionActions {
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
