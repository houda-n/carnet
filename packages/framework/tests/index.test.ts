import { describe, expect, it } from 'vitest';
import * as framework from '../src/index.ts';

describe('API publique', () => {
  it('expose les briques du framework', () => {
    expect(framework.Kernel).toBeTypeOf('function');
    expect(framework.validateConfig).toBeTypeOf('function');
    expect(framework.ConfigError).toBeTypeOf('function');
    expect(framework.HttpError).toBeTypeOf('function');
    expect(framework.toErrorResponse).toBeTypeOf('function');
    expect(framework.Route).toBeTypeOf('function');
    expect(framework.PendingRoute).toBeTypeOf('function');
    expect(framework.RoutingError).toBeTypeOf('function');
    expect(framework.runPipeline).toBeTypeOf('function');
    expect(framework.PipelineError).toBeTypeOf('function');
    expect(framework.RequestState).toBeTypeOf('function');
    expect(framework.stateKey).toBeTypeOf('function');
    expect(framework.jsonBody).toBeTypeOf('function');
    expect(framework.logger).toBeTypeOf('function');
    expect(framework.cors).toBeTypeOf('function');
    expect(framework.rateLimit).toBeTypeOf('function');
    expect(framework.compression).toBeTypeOf('function');
    expect(framework.metrics).toBeTypeOf('function');
    expect(framework.clientIp).toBeTypeOf('function');
    expect(framework.HttpResponse).toBeTypeOf('function');
    expect(framework.json).toBeTypeOf('function');
    expect(framework.eventStream).toBeTypeOf('function');
    expect(framework.respond).toBeTypeOf('function');
  });
});
