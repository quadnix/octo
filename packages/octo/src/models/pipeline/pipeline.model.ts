import { strict as assert } from 'assert';
import type { UnknownModel } from '../../app.type.js';
import { Model } from '../../decorators/model.decorator.js';
import { AModel } from '../model.abstract.js';
import { PipelineSchema } from './pipeline.schema.js';

/**
 * A Pipeline model is a CI/CD pipeline that automates tasks,
 * including building and deploying code, running Octo projects, and more.
 *
 * :::danger Danger
 * `Pipeline` is not yet supported in Octo!
 * :::
 *
 * @example
 * ```ts
 * const pipeline = new Pipeline('MyPipeline');
 * ```
 *
 * @group Models/Pipeline
 *
 * @see Definition of [Default Models](/docs/fundamentals/models#default-models).
 */
@Model<Pipeline>('@octo', 'pipeline', PipelineSchema)
export class Pipeline extends AModel<PipelineSchema, Pipeline> {
  /**
   * The pipeline's instructions, in the order they run.
   */
  readonly instructionSet: string[] = [];

  /**
   * The pipeline's name, unique in the app.
   */
  readonly pipelineName: string;

  /**
   * @param pipelineName The name of the pipeline, unique within the app.
   */
  constructor(pipelineName: string) {
    super();
    this.pipelineName = pipelineName;
  }

  /**
   * @internal
   */
  static override async unSynth(
    pipeline: PipelineSchema,
    deReferenceContext: (context: string) => Promise<UnknownModel>,
  ): Promise<Pipeline> {
    assert(!!deReferenceContext);

    const newPipeline = new Pipeline(pipeline.pipelineName);
    newPipeline.instructionSet.push(...pipeline.instructionSet);
    return newPipeline;
  }

  /**
   * @internal
   */
  override setContext(): string | undefined {
    const parents = this.getParents();
    const app = parents['app']?.[0]?.to;
    if (!app) {
      return undefined;
    }
    return [`${(this.constructor as typeof Pipeline).NODE_NAME}=${this.pipelineName}`, app.getContext()].join(',');
  }

  /**
   * @internal
   */
  override synth(): PipelineSchema {
    return {
      instructionSet: JSON.parse(JSON.stringify(this.instructionSet)),
      pipelineName: this.pipelineName,
    };
  }
}
