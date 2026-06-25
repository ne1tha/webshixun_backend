import { describe, expect, it } from 'vitest';

import {
  DEFAULT_OTLP_ENDPOINT,
  API_GATEWAY_PUBLIC_PORT,
  PROJECT_CODE_NAME,
  SERVICE_PORTS,
  defaultRuntime,
  loadObservabilityConfig,
  serviceBaseUrl
} from './index';

describe('@edu/config public surface', () => {
  it('keeps the project code name and default runtime stable', () => {
    expect(PROJECT_CODE_NAME).toBe('python-data-nexus');
    expect(defaultRuntime).toEqual({
      appName: 'python-data-nexus',
      environment: 'development'
    });
  });

  it('exports the fixed service port table for downstream services', () => {
    expect(API_GATEWAY_PUBLIC_PORT).toBe(443);
    expect(SERVICE_PORTS['lms-core']).toBe(8000);
    expect(SERVICE_PORTS.community).toBe(8001);
    expect(SERVICE_PORTS.discussion).toBe(8002);
    expect(SERVICE_PORTS.lightrag).toBe(8020);
    expect(SERVICE_PORTS.pykt).toBe(8021);
    expect(SERVICE_PORTS['ai-tutor']).toBe(8022);
    expect(SERVICE_PORTS['execution-runner']).toBe(8090);
    expect(SERVICE_PORTS['ralph-lrs']).toBe(8100);
  });

  it('builds Docker-internal base URLs from the shared service table', () => {
    expect(serviceBaseUrl('community')).toBe('http://community-service:8001');
    expect(serviceBaseUrl('ai-tutor')).toBe('http://ai-tutor-service:8022');
  });

  it('loads observability config from explicit env and safe defaults', () => {
    expect(loadObservabilityConfig({}, 'lms-core')).toEqual({
      serviceName: 'lms-core',
      otlpEndpoint: DEFAULT_OTLP_ENDPOINT,
      logLevel: 'INFO',
      environment: 'development'
    });

    expect(
      loadObservabilityConfig(
        {
          SERVICE_NAME: 'community',
          OTLP_ENDPOINT: 'http://collector:4317',
          LOG_LEVEL: 'debug',
          ENVIRONMENT: 'production'
        },
        'lms-core'
      )
    ).toEqual({
      serviceName: 'community',
      otlpEndpoint: 'http://collector:4317',
      logLevel: 'DEBUG',
      environment: 'production'
    });
  });

  it('rejects invented service names before they leak into runtime config', () => {
    expect(() => loadObservabilityConfig({ SERVICE_NAME: 'invented-service' }, 'lms-core')).toThrow(
      'Unsupported SERVICE_NAME'
    );
    expect(() => loadObservabilityConfig({ SERVICE_NAME: 'gateway' }, 'lms-core')).toThrow(
      'Unsupported SERVICE_NAME'
    );
  });
});
