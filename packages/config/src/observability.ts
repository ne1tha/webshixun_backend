import type { DeploymentEnvironment } from '@edu/contracts';

import { type BackendServiceName, defaultRuntime, isBackendServiceName, isDeploymentEnvironment } from './runtime';

export const DEFAULT_OTLP_ENDPOINT = 'http://jaeger:4317';
export const LOG_LEVELS = ['DEBUG', 'INFO', 'WARNING', 'ERROR', 'CRITICAL'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export type ObservabilityConfig = {
  serviceName: BackendServiceName;
  otlpEndpoint: string;
  logLevel: LogLevel;
  environment: DeploymentEnvironment;
};

export type ObservabilityEnv = {
  SERVICE_NAME?: string;
  OTLP_ENDPOINT?: string;
  LOG_LEVEL?: string;
  ENVIRONMENT?: string;
};

export function loadObservabilityConfig(
  env: ObservabilityEnv,
  fallbackServiceName: BackendServiceName
): ObservabilityConfig {
  const rawServiceName = env.SERVICE_NAME ?? fallbackServiceName;
  if (!isBackendServiceName(rawServiceName)) {
    throw new Error(`Unsupported SERVICE_NAME: ${rawServiceName}`);
  }

  const rawEnvironment = env.ENVIRONMENT ?? defaultRuntime.environment;
  if (!isDeploymentEnvironment(rawEnvironment)) {
    throw new Error(`Unsupported ENVIRONMENT: ${rawEnvironment}`);
  }

  const rawLogLevel = (env.LOG_LEVEL ?? 'INFO').toUpperCase();
  if (!isLogLevel(rawLogLevel)) {
    throw new Error(`Unsupported LOG_LEVEL: ${rawLogLevel}`);
  }

  return {
    serviceName: rawServiceName,
    otlpEndpoint: env.OTLP_ENDPOINT ?? DEFAULT_OTLP_ENDPOINT,
    logLevel: rawLogLevel,
    environment: rawEnvironment
  };
}

export function isLogLevel(value: string): value is LogLevel {
  return (LOG_LEVELS as readonly string[]).includes(value);
}
