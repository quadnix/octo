import type { TerraformFolderOutput, TerraformResourceOutput, UnknownResource } from '../app.type.js';
import { TransactionError } from '../errors/index.js';
import type { CommitModeCompletedEvent } from '../events/index.js';
import { Container } from '../functions/container/container.js';
import { aggregateResourceActions } from '../functions/diff/aggregate-resource-actions.js';
import type { DiffMetadata } from '../functions/diff/diff-metadata.js';
import { DiffAction } from '../functions/diff/diff.js';
import { ResourceDataRepository } from '../resources/resource-data.repository.js';
import { ATerraformResource } from '../resources/terraform-resource.abstract.js';
import { ImportService } from '../services/import/import.service.js';
import { InputService } from '../services/input/input.service.js';
import { TerraformService } from '../services/terraform/terraform.service.js';
import { TransactionService } from '../services/transaction/transaction.service.js';
import type { ModelTransactionResult } from './apply-transaction.js';

export type TerraformOutputs = Record<string, { value: unknown }>;
/**
 * The `commit` step: records a terraform apply back into octo state.
 *
 * @internal
 */
export class CommitMode {
  /**
   * Records a terraform apply back into octo's state: Committed ← Cloud. The catch-up step of a
   * run, not a drift resolver.
   *
   * Operates on the resource graph the `transaction` already built: reads every module folder's outputs
   * from the caller-supplied `outputs` map (keyed by module id), populates resource responses by the
   * `${resourceId}-${key}` convention, and syncs the actual graph to the new graph.
   *
   * Rejects — all-or-nothing, throwing before any mutation: a declared output that is missing
   * (partial apply) or carries a null value (broken apply). `partial` turns those rejections into
   * warnings and keeps every resource whose outputs did not all resolve, or whose folder never applied,
   * at its last committed state, which is what lets a failed apply still record the half that worked.
   * Outputs are demanded only for the modules the sweep filled — never for an emptied (deleted) folder,
   * whose destroy simply drops its resources from the committed state. A partial commit holding no
   * outputs for an emptied folder keeps what it held instead, as its destroy is not confirmed. Warns: outputs supplied for a
   * folder that is neither in intent nor in the committed folder record (`previousFolders`) are ignored
   * — octo never fails on, or touches, a folder it does not recognize; re-declaring the module in intent
   * re-adopts it.
   *
   * Returns the model transaction so {@link Octo} can run the persistence + commit hooks it owns,
   * plus a description of what was committed for the caller to emit and surface.
   *
   * `previousMappings` is the octo→terraform mapping persisted by the last commit. It supplies the
   * module and addresses of resources being deleted, which this run's sweep no longer renders.
   * `addressDigests` is what each module's terraform state now holds, by address: an address whose
   * digest matches the one the last commit recorded is reported unchanged, and each resource's
   * digests are returned for the next commit, its last committed ones where it stays uncommitted.
   *
   * @internal
   */
  static async commit({
    addressDigests = new Map(),
    outputs,
    partial = false,
    previousFolders = [],
    previousMappings = [],
    transaction,
  }: {
    addressDigests?: Map<string, Map<string, string>>;
    outputs: Map<string, TerraformOutputs>;
    partial?: boolean;
    previousFolders?: TerraformFolderOutput[];
    previousMappings?: TerraformResourceOutput[];
    transaction: ModelTransactionResult;
  }): Promise<{
    addressDigestsByContext: Map<string, Record<string, string>>;
    emptiedModuleIds: string[];
    externalResourceIds: string[];
    modelTransaction: DiffMetadata[][];
    resources: CommitModeCompletedEvent['payload']['resources'];
    responses: { key: string; previousValue?: string; resourceContext: string; value: string }[];
    retainedMappings: TerraformResourceOutput[];
    warnings: { message: string; moduleId?: string }[];
  }> {
    const container = Container.getInstance();
    const [importService, inputService, resourceDataRepository, terraformService, transactionService] =
      await Promise.all([
        container.get(ImportService),
        container.get(InputService),
        container.get(ResourceDataRepository),
        container.get(TerraformService),
        container.get(TransactionService),
      ]);

    const { modelTransaction } = transaction;

    const mappings = terraformService.getOctoTerraformResourceMappings();

    const warnings: { message: string; moduleId?: string }[] = [];

    // Read every filled module folder's outputs from the caller-supplied map. A folder with no
    // outputs at all never applied, which a partial commit records as a warning and skips.
    const outputsByModule = new Map<string, TerraformOutputs>();
    const moduleIdsWithoutOutputs: string[] = [];
    for (const moduleId of terraformService.getModuleIds()) {
      const moduleOutputs = outputs.get(moduleId);
      if (moduleOutputs === undefined) {
        if (!partial) {
          throw new TransactionError(`No terraform outputs provided for module "${moduleId}"!`);
        }
        warnings.push({
          message: `No terraform outputs for module "${moduleId}"; its resources are left uncommitted.`,
          moduleId,
        });
        moduleIdsWithoutOutputs.push(moduleId);
        continue;
      }
      outputsByModule.set(moduleId, moduleOutputs);
    }

    // An emptied folder a partial commit has no outputs for did not finish its destroy, so what it held
    // keeps its last committed state, and the next run destroys it again.
    const unconfirmedEmptiedModuleIds = partial
      ? previousFolders
          .map((folder) => folder.moduleId)
          .filter((moduleId) => !terraformService.getModuleIds().includes(moduleId) && !outputs.has(moduleId))
      : [];
    for (const moduleId of unconfirmedEmptiedModuleIds) {
      warnings.push({
        message: `No terraform outputs for emptied module "${moduleId}"; what it held is left uncommitted.`,
        moduleId,
      });
      moduleIdsWithoutOutputs.push(moduleId);
    }

    // Outputs for a folder octo does not track (not in intent, not in the committed folder record)
    // are ignored: warn, never reject. Tracked-but-emptied folders pass silently — their outputs
    // (if any) are simply not demanded or read.
    const trackedModuleIds = new Set([
      ...terraformService.getModuleIds(),
      ...previousFolders.map((folder) => folder.moduleId),
    ]);
    for (const moduleId of outputs.keys()) {
      if (!trackedModuleIds.has(moduleId)) {
        warnings.push({
          message:
            `Terraform outputs supplied for folder "${moduleId}", which octo does not track (not in intent or committed ` +
            'state); ignoring it. Re-declare its module in intent to re-adopt it.',
          moduleId,
        });
      }
    }

    // Populate responses; collect all missing and null outputs before failing. Non-null values are
    // coerced to string to honor the flat-string response contract; a null value is rejected — no
    // resource legitimately emits one, so it signals a broken apply and must not corrupt octo state.
    const missingOutputs: string[] = [];
    const nullOutputs: string[] = [];
    const responseUpdates: { key: string; resource: UnknownResource; value: string }[] = [];
    const unresolvedResourceContexts = new Set<string>();
    for (const mapping of mappings) {
      const resource = resourceDataRepository.getNewResourceByContext(mapping.resourceContext);
      if (!resource) {
        continue;
      }

      const outputs = outputsByModule.get(mapping.moduleId) ?? {};

      // A resource is recorded only when every one of its outputs resolved, so a partial commit never
      // half-records one.
      const resourceUpdates: { key: string; resource: UnknownResource; value: string }[] = [];
      let isResolved = true;

      if (mapping.entireResponseOutput !== undefined) {
        const outputName = mapping.entireResponseOutput;
        if (!(outputName in outputs)) {
          missingOutputs.push(`${mapping.moduleId}/${outputName}`);
          isResolved = false;
        } else if (outputs[outputName].value === null || outputs[outputName].value === undefined) {
          nullOutputs.push(`${mapping.moduleId}/${outputName}`);
          isResolved = false;
        } else {
          const wholeResponse = outputs[outputName].value as Record<string, unknown>;
          for (const [key, value] of Object.entries(wholeResponse)) {
            if (value === null || value === undefined) {
              nullOutputs.push(`${mapping.moduleId}/${outputName}.${key}`);
              isResolved = false;
            } else {
              resourceUpdates.push({ key, resource, value: String(value) });
            }
          }
        }
      } else {
        for (const { key, outputName } of mapping.outputMappings) {
          if (!(outputName in outputs)) {
            missingOutputs.push(`${mapping.moduleId}/${outputName}`);
            isResolved = false;
          } else if (outputs[outputName].value === null || outputs[outputName].value === undefined) {
            nullOutputs.push(`${mapping.moduleId}/${outputName}`);
            isResolved = false;
          } else {
            resourceUpdates.push({ key, resource, value: String(outputs[outputName].value) });
          }
        }
      }

      if (isResolved) {
        responseUpdates.push(...resourceUpdates);
      } else {
        unresolvedResourceContexts.add(mapping.resourceContext);
      }
    }

    if (!partial && missingOutputs.length > 0) {
      throw new TransactionError(
        `Cannot commit: missing terraform outputs (partial apply?): ${missingOutputs.join(', ')}! ` +
          'Octo state is unchanged. Re-run with a partial commit to record what did apply.',
      );
    }
    if (!partial && nullOutputs.length > 0) {
      throw new TransactionError(
        `Cannot commit: null terraform outputs (broken apply?): ${nullOutputs.join(', ')}! ` +
          'A declared output must carry a value. Octo state is unchanged.',
      );
    }
    if (unresolvedResourceContexts.size > 0) {
      warnings.push({
        message:
          `Partial commit: ${unresolvedResourceContexts.size} resource(s) left uncommitted because their terraform ` +
          `outputs are missing or null: ${[...unresolvedResourceContexts].sort().join(', ')}. Each keeps its last ` +
          'committed state, if it had one, and the next run plans it again.',
      });
    }

    // A folder that never applied confirms none of its resources, those without outputs included.
    for (const mapping of mappings) {
      if (moduleIdsWithoutOutputs.includes(mapping.moduleId)) {
        unresolvedResourceContexts.add(mapping.resourceContext);
      }
    }

    // Capture the previous value before overwriting.
    const responses: { key: string; previousValue?: string; resourceContext: string; value: string }[] = [];
    for (const { key, resource, value } of responseUpdates) {
      const previousValue = resource.response[key];
      responses.push({
        key,
        previousValue: previousValue === undefined ? undefined : String(previousValue),
        resourceContext: resource.getContext(),
        value,
      });
      resource.response[key] = value;
    }

    // Tell every deleted external resource to delete itself, before anything is recorded.
    //
    // Terraform cannot: octo deletes a resource by removing its block from the configuration, and
    // terraform will not run a `when = destroy` provisioner for a resource that is no longer in the
    // configuration - it drops the `null_resource` from state and moves on, so the callback never
    // fires. Without this the real thing outlives both state files with nothing tracking it.
    //
    // These deletes sit outside terraform's graph, so they run over the whole diff set with no regard
    // for the order terraform destroyed anything in. That is only safe once terraform reached the
    // desired state everywhere: an apply that stopped short leaves live infrastructure still pointing
    // at what is about to be deleted, and octo cannot tell which. So an unconfirmed apply defers every
    // one of them instead, keeping the resources recorded as present for the next run to delete.
    //
    // Placed before the sync deliberately. A delete that throws aborts the commit with octo state
    // untouched, so the resource is still recorded as present and the deletion is retried next run.
    const successors = transactionService.getExternalResourceSuccessors();
    const deferredResourceContexts = new Set<string>();
    if (moduleIdsWithoutOutputs.length > 0 || unresolvedResourceContexts.size > 0) {
      for (const diff of transactionService.getExternalResourceDeletes(transaction.resourceDiffs)) {
        deferredResourceContexts.add((diff.node as UnknownResource).getContext());
      }
      if (deferredResourceContexts.size > 0) {
        warnings.push({
          message:
            `Partial commit: ${deferredResourceContexts.size} external resource(s) were not deleted because this ` +
            `apply was not confirmed everywhere: ${[...deferredResourceContexts].sort().join(', ')}. They stay ` +
            'recorded as present, and the next successful run deletes them.',
        });
      }
    } else {
      await transactionService.applyExternalResourceDeletes(transaction.resourceDiffs);
    }
    for (const mapping of previousMappings) {
      if (unconfirmedEmptiedModuleIds.includes(mapping.moduleId)) {
        deferredResourceContexts.add(mapping.resourceContext);
      }
    }

    // Terraform has applied the desired state: actual ← new, less anything a partial commit could not
    // confirm, plus anything whose deletion was deferred.
    const heldBackResourceContexts = resourceDataRepository.syncActualToNew(
      unresolvedResourceContexts,
      deferredResourceContexts,
    );
    if (heldBackResourceContexts.length > 0) {
      warnings.push({
        message:
          `Partial commit: ${heldBackResourceContexts.length} resource(s) left uncommitted because a resource they ` +
          `stand on is: ${heldBackResourceContexts.sort().join(', ')}. Each keeps its last committed state, if it ` +
          'had one, and the next run plans it again.',
      });
      for (const context of heldBackResourceContexts) {
        unresolvedResourceContexts.add(context);
      }
    }

    // Describe what was committed. Addresses come from this run's sweep, falling back to the last
    // commit's mapping for deleted resources, which the sweep no longer renders.
    const mappingByContext = new Map(mappings.map((mapping) => [mapping.resourceContext, mapping]));
    const previousByContext = new Map(previousMappings.map((mapping) => [mapping.resourceContext, mapping]));

    // A resource taking over a committed one's terraform state, or an external resource succeeding one, is
    // one piece of infrastructure, changed in place: its ADD reads as an update, and the old one's DELETE
    // is not reported.
    const moves = terraformService.getMoves();
    const movedFromResourceIds = new Set([
      ...moves.map(({ fromResourceId }) => fromResourceId),
      ...[...successors.keys()].map((r) => r.resourceId),
    ]);
    const movedToResourceIds = new Set([
      ...moves.map(({ toResourceId }) => toResourceId),
      ...[...successors.values()].map((r) => r.resourceId),
    ]);

    // An address is unchanged where terraform's state holds what it held at the last commit, which
    // needs the digest that commit recorded.
    const isUnchanged = (resourceContext: string, moduleId: string | undefined, address: string): boolean => {
      const previousDigest = previousByContext.get(resourceContext)?.terraformAddressDigests?.[address];
      return previousDigest !== undefined && addressDigests.get(moduleId ?? '')?.get(address) === previousDigest;
    };

    const resources = [...aggregateResourceActions(transaction.resourceDiffs.flat()).entries()]
      .filter(
        ([resourceContext, action]) =>
          !unresolvedResourceContexts.has(resourceContext) &&
          !deferredResourceContexts.has(resourceContext) &&
          !(action.action === DiffAction.DELETE && movedFromResourceIds.has(action.resourceId)),
      )
      .map(([resourceContext, action]) => {
        const mapping = mappingByContext.get(resourceContext) ?? previousByContext.get(resourceContext);
        return {
          action:
            action.action === DiffAction.ADD && movedToResourceIds.has(action.resourceId)
              ? DiffAction.UPDATE
              : action.action,
          moduleId: mapping?.moduleId,
          previousTerraformAddresses: previousByContext.get(resourceContext)?.terraformAddresses ?? [],
          reason: action.reason,
          resourceContext,
          resourceId: action.resourceId,
          terraformAddresses: mapping?.terraformAddresses ?? [],
          unchangedTerraformAddresses: (mapping?.terraformAddresses ?? []).filter((address) =>
            isUnchanged(resourceContext, mapping?.moduleId, address),
          ),
        };
      });

    // Record what terraform's state holds for each committed resource's addresses, and keep the last
    // commit's record for one left uncommitted.
    const addressDigestsByContext = new Map<string, Record<string, string>>();
    for (const mapping of mappings) {
      const isCommitted =
        !unresolvedResourceContexts.has(mapping.resourceContext) &&
        !deferredResourceContexts.has(mapping.resourceContext);
      const digests: Record<string, string> = {};
      for (const address of mapping.terraformAddresses) {
        const digest = isCommitted
          ? addressDigests.get(mapping.moduleId)?.get(address)
          : previousByContext.get(mapping.resourceContext)?.terraformAddressDigests?.[address];
        if (digest !== undefined) {
          digests[address] = digest;
        }
      }
      addressDigestsByContext.set(mapping.resourceContext, digests);
    }

    const writtenModuleIds = terraformService.getModuleIds();
    const emptiedModuleIds = previousFolders
      .map((folder) => folder.moduleId)
      .filter((moduleId) => !writtenModuleIds.includes(moduleId));

    // Every external resource whose response is now part of the committed graph. One left out of a
    // partial commit is excluded: its published record is still the only copy of what it produced.
    // One imported from another app published its record there, not here.
    const externalResourceIds = [
      ...new Set(
        [
          ...resourceDataRepository.getNewResourcesByProperties(),
          ...transaction.resourceDiffs.flat().map((diff) => diff.node as UnknownResource),
        ]
          .filter((resource) => !(resource instanceof ATerraformResource))
          .filter((resource) => !importService.isImportedModule(inputService.getModuleIdFromResource(resource)))
          .filter((resource) => !unresolvedResourceContexts.has(resource.getContext()))
          .map((resource) => resource.resourceId),
      ),
    ];

    // A resource kept at its last committed state that this run no longer renders keeps its last mapping.
    const retainedMappings = previousMappings.filter(
      (mapping) =>
        !mappingByContext.has(mapping.resourceContext) &&
        resourceDataRepository.getActualResourceByContext(mapping.resourceContext) !== undefined,
    );

    return {
      addressDigestsByContext,
      emptiedModuleIds,
      externalResourceIds,
      modelTransaction,
      resources,
      responses,
      retainedMappings,
      warnings,
    };
  }
}
