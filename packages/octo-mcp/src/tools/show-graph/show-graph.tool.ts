import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { StatePhase } from '@quadnix/octo-backend-state-management-service-sdk';
import { z } from 'zod';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { BackendUtility } from '../../utilities/backend/backend.utility.js';
import { BrowserUtility } from '../../utilities/browser/browser.utility.js';
import { CredentialUtility } from '../../utilities/credential/credential.utility.js';
import { ProjectUtility } from '../../utilities/project/project.utility.js';
import { type IOctoTool, TOOL_INPUTS, type ToolInput } from '../octo-tool.interface.js';

const INPUT = { projectDirectory: TOOL_INPUTS.projectDirectory };

const OUTPUT = { commitId: z.string(), url: z.string() };

/**
 * `show_graph`: opens the graph of the app's newest sealed state in the web app.
 */
export class ShowGraphTool implements IOctoTool<typeof INPUT, typeof OUTPUT> {
  readonly annotations = {
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
    readOnlyHint: true,
  };

  readonly description =
    "Opens the graph of the project's newest sealed state in the Octo web app, and answers with its link.";

  readonly inputSchema = INPUT;

  readonly name = 'show_graph';

  readonly outputSchema = OUTPUT;

  /**
   * {@inheritDoc IOctoTool.handle}
   */
  async handle({ projectDirectory }: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const stateProvider = await ProjectUtility.readStateProvider(projectDirectory);
    if (stateProvider?.type !== 'RemoteStateProvider') {
      return AnswerUtility.failure('The graph is shown by the Octo web app, which reads remote state only.');
    }
    const credential = await CredentialUtility.read(stateProvider.environment);
    if (!credential) {
      return AnswerUtility.failure(`Not signed in to Octo (${stateProvider.environment})! Call \`sign_in\` first.`);
    }

    // Find the newest sealed state.
    const client = BackendUtility.createStateManagementServiceClient(stateProvider.environment);
    const response = await client.getStates(
      stateProvider.organizationId,
      stateProvider.appId,
      undefined,
      1,
      StatePhase.Commit,
      { headers: { 'x-session-id': credential.session } },
    );
    if (!BackendUtility.isSuccess(response)) {
      return AnswerUtility.failure(`Cannot read the app's states: ${BackendUtility.readErrorMessage(response)}`);
    }
    const [state] = response.data.states;
    if (!state) {
      return AnswerUtility.failure('The app has no sealed state yet, so there is no graph to show.');
    }

    // Open its graph page.
    const url =
      `${BackendUtility.WEB_APP_URLS[stateProvider.environment]}organizations/${stateProvider.organizationId}` +
      `/apps/${stateProvider.appId}/states/${state.commitId}/graph`;
    BrowserUtility.open(url);
    return AnswerUtility.success(`Opened the graph of commit ${state.commitId} in the browser: ${url}`, {
      commitId: state.commitId,
      url,
    });
  }
}
