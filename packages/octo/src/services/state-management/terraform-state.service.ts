import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Factory } from '../../decorators/factory.decorator.js';
import { StateNotFoundTransactionError } from '../../errors/index.js';
import { Container } from '../../functions/container/container.js';
import { StateManagementService } from './state-management.service.js';

const TERRAFORM_STATE_FILE_NAME = 'terraform.tfstate';

/**
 * Moves each module folder's `terraform.tfstate` in and out of Octo's {@link IStateProvider}.
 *
 * Terraform's record of what exists is the one thing Octo cannot rebuild, and a local backend leaves
 * it in the module folder where only the machine that ran the apply can see it. Checking it out
 * before a terraform command and back in after puts it wherever Octo state already lives, so a team
 * sharing Octo state shares terraform state with it.
 *
 * Check-in is frequent rather than atomic: it runs on every terraform command's return, success or
 * failure, and on a timer through a long apply. A partial record of what exists beats none.
 *
 * {@link TerraformUtility} drives this around every command it runs, so nothing calls it directly.
 *
 * @internal
 */
export class TerraformStateService {
  private checkInQueue: Promise<void> = Promise.resolve();

  private isPeriodicCheckInRunning = false;

  private periodicCheckIn: NodeJS.Timeout | undefined;

  private readonly stateManagementService: StateManagementService;

  /**
   * @param stateManagementService Where terraform state is read from and written to.
   */
  constructor(stateManagementService: StateManagementService) {
    this.stateManagementService = stateManagementService;
  }

  /**
   * Writes every module folder's terraform state to the state provider, as one change.
   *
   * A folder holding no state file, or one recording no resources, has its state **deleted** rather
   * than written - that is a module terraform has destroyed, and a file recording nothing is a file
   * worth nobody's history. A file that does not parse is left out, keeping the provider's copy:
   * terraform rewrites the file in place, so a check-in during a command can read it empty or half
   * written.
   *
   * Check-ins are serialized, so the one on a command's return never races the one on the timer.
   */
  async checkIn(terragruntDir: string, moduleIds: string[]): Promise<void> {
    this.checkInQueue = this.checkInQueue.then(
      () => this.writeStates(terragruntDir, moduleIds),
      () => this.writeStates(terragruntDir, moduleIds),
    );

    return this.checkInQueue;
  }

  /**
   * Writes the state provider's terraform state into every module folder.
   *
   * A module the provider holds nothing for keeps whatever its folder already has, which is what
   * adopts the state of a stack that ran with a local backend until now. A folder whose state is
   * ahead of the provider's keeps it too, which is what a run killed before its last check-in
   * leaves behind. The check-in that follows hands either to the provider.
   */
  async checkOut(terragruntDir: string, moduleIds: string[]): Promise<void> {
    for (const moduleId of moduleIds) {
      let data: Buffer;
      try {
        data = await this.stateManagementService.getState(this.stateFileName(moduleId));
      } catch (error) {
        if (error instanceof StateNotFoundTransactionError) {
          continue;
        }
        throw error;
      }

      const stateFilePath = join(terragruntDir, moduleId, TERRAFORM_STATE_FILE_NAME);
      if (await this.isFolderStateAhead(stateFilePath, data)) {
        continue;
      }

      await writeFile(stateFilePath, data);
    }
  }

  /**
   * Each managed terraform address in a module's state, with a digest of what its instances hold, so
   * two commits can tell which addresses an apply between them changed. Empty when the state provider
   * holds no state for the module.
   */
  async getAddressDigests(moduleId: string): Promise<Map<string, string>> {
    let data: Buffer;
    try {
      data = await this.stateManagementService.getState(this.stateFileName(moduleId));
    } catch (error) {
      if (error instanceof StateNotFoundTransactionError) {
        return new Map();
      }
      throw error;
    }

    const resources = (this.parseState(data)?.resources ?? []) as {
      instances?: { attributes?: unknown; index_key?: unknown }[];
      mode?: string;
      name: string;
      type: string;
    }[];
    return new Map(
      resources
        .filter((resource) => resource.mode === 'managed')
        .map((resource) => [
          `${resource.type}.${resource.name}`,
          createHash('sha256')
            .update(
              JSON.stringify(
                (resource.instances ?? []).map(({ attributes, index_key }) => ({ attributes, index_key })),
              ),
            )
            .digest('hex'),
        ]),
    );
  }

  /**
   * The state moves the last generate recorded, each from one module folder into another.
   */
  async getRecordedMoves(): Promise<
    {
      addresses: { from: string; to: string }[];
      fromModuleId: string;
      moduleId: string;
      outputs: { from: string; to: string }[];
    }[]
  > {
    const { userData } = await this.stateManagementService.getModelState(
      this.stateManagementService.modelStateFileName,
    );

    return (userData.terraformFolders ?? []).flatMap(({ moduleId, moves = [] }) =>
      moves.map(({ addresses, fromModuleId, outputs }) => ({ addresses, fromModuleId, moduleId, outputs })),
    );
  }

  /**
   * The provider each resource in a module's terraform state is bound to, as terraform writes it
   * (`provider["registry.terraform.io/hashicorp/aws"].<alias>`). Empty when the state provider holds
   * none for the module, which it does only while that state records a resource.
   */
  async getStateProviders(moduleId: string): Promise<string[]> {
    let data: Buffer;
    try {
      data = await this.stateManagementService.getState(this.stateFileName(moduleId));
    } catch (error) {
      if (error instanceof StateNotFoundTransactionError) {
        return [];
      }
      throw error;
    }

    const resources = (this.parseState(data)?.resources ?? []) as { provider?: string }[];
    return [...new Set(resources.map((resource) => resource.provider).filter((provider) => provider !== undefined))];
  }

  /**
   * Starts checking state in every `intervalInMs`, bounding what a killed runner loses to one interval.
   */
  startPeriodicCheckIn(terragruntDir: string, moduleIds: string[], intervalInMs: number): void {
    if (this.periodicCheckIn) {
      return;
    }

    this.periodicCheckIn = setInterval(() => {
      // Skip the tick while the last one is still checking in, rather than waiting behind it.
      if (this.isPeriodicCheckInRunning) {
        return;
      }
      this.isPeriodicCheckInRunning = true;

      // A tick that fails is not worth aborting the terraform command that is still running - the
      // check-in on its return reports the failure instead.
      void this.checkIn(terragruntDir, moduleIds)
        .catch(() => {})
        .finally(() => {
          this.isPeriodicCheckInRunning = false;
        });
    }, intervalInMs);
  }

  /**
   * Stops the timer {@link TerraformStateService.startPeriodicCheckIn} started.
   */
  stopPeriodicCheckIn(): void {
    if (this.periodicCheckIn) {
      clearInterval(this.periodicCheckIn);
      this.periodicCheckIn = undefined;
    }
  }

  /**
   * Whether the folder's terraform state is a later write of the same state the provider holds: the
   * same `lineage`, and a higher `serial`. State that cannot be read or parsed is never ahead.
   */
  private async isFolderStateAhead(stateFilePath: string, providerData: Buffer): Promise<boolean> {
    try {
      const folderState = JSON.parse(await readFile(stateFilePath, 'utf-8')) as { lineage?: string; serial?: number };
      const providerState = JSON.parse(providerData.toString()) as { lineage?: string; serial?: number };

      return (
        typeof folderState.serial === 'number' &&
        typeof providerState.serial === 'number' &&
        folderState.lineage === providerState.lineage &&
        folderState.serial > providerState.serial
      );
    } catch {
      return false;
    }
  }

  /**
   * A terraform state file's contents, or `undefined` when it does not parse.
   */
  private parseState(data: Buffer): { resources?: unknown[] } | undefined {
    try {
      return JSON.parse(data.toString());
    } catch {
      return undefined;
    }
  }

  /**
   * The name one module's terraform state is stored under, alongside Octo's own state files.
   */
  private stateFileName(moduleId: string): string {
    return `${moduleId}.tfstate`;
  }

  /**
   * The body of a check-in, run one at a time through {@link TerraformStateService.checkIn}.
   */
  private async writeStates(terragruntDir: string, moduleIds: string[]): Promise<void> {
    const stateFiles: Parameters<StateManagementService['saveStates']>[0] = [];

    for (const moduleId of moduleIds) {
      const stateFilePath = join(terragruntDir, moduleId, TERRAFORM_STATE_FILE_NAME);
      const stateFileName = this.stateFileName(moduleId);

      // Delete the state of a module with no state file.
      if (!existsSync(stateFilePath)) {
        stateFiles.push({ data: undefined, stateFileName });
        continue;
      }

      // Skip a file terraform is still writing.
      const data = await readFile(stateFilePath);
      const state = this.parseState(data);
      if (!state) {
        continue;
      }

      // Delete the state of a module recording no resources, and write every other.
      const holdsNoResources = Array.isArray(state.resources) && state.resources.length === 0;
      stateFiles.push({ data: holdsNoResources ? undefined : data, stateFileName });
    }

    await this.stateManagementService.saveStates(stateFiles);
  }
}

/**
 * @internal
 */
@Factory<TerraformStateService>(TerraformStateService)
export class TerraformStateServiceFactory {
  /**
   * Never cached: {@link Octo.initialize} builds a new {@link StateManagementService} around the
   * provider it is given, and a cached instance would go on writing to the previous one.
   *
   * @internal
   */
  static async create(): Promise<TerraformStateService> {
    const stateManagementService = await Container.getInstance().get(StateManagementService);
    return new TerraformStateService(stateManagementService);
  }
}
