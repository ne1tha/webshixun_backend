import type { DeploymentEnvironment, ServiceName } from '@edu/contracts';
import { DEPLOYMENT_ENVIRONMENTS, SERVICE_NAMES } from '@edu/contracts';

export const PROJECT_CODE_NAME = 'python-data-nexus';
export const WORKSPACE_PACKAGE_PREFIX = '@edu';
export const API_GATEWAY_PUBLIC_PORT = 443;

export type BackendServiceName = Exclude<ServiceName, 'gateway'>;

export const SERVICE_PORTS = {
  'lms-core': 8000,
  community: 8001,
  discussion: 8002,
  lightrag: 8020,
  pykt: 8021,
  'ai-tutor': 8022,
  'ralph-lrs': 8100,
  'execution-runner': 8090
} as const satisfies Record<BackendServiceName, number>;

export const SERVICE_INTERNAL_HOSTS = {
  'lms-core': 'lms-core',
  community: 'community-service',
  discussion: 'discussion-service',
  lightrag: 'lightrag-service',
  pykt: 'pykt-service',
  'ai-tutor': 'ai-tutor-service',
  'ralph-lrs': 'ralph-lrs',
  'execution-runner': 'execution-runner'
} as const satisfies Record<BackendServiceName, string>;

export type AppRuntime = {
  appName: typeof PROJECT_CODE_NAME;
  environment: DeploymentEnvironment;
};

export const defaultRuntime: AppRuntime = {
  appName: PROJECT_CODE_NAME,
  environment: 'development'
};

export function isServiceName(value: string): value is ServiceName {
  return (SERVICE_NAMES as readonly string[]).includes(value);
}

export function isBackendServiceName(value: string): value is BackendServiceName {
  return isServiceName(value) && value !== 'gateway';
}

export function isDeploymentEnvironment(value: string): value is DeploymentEnvironment {
  return (DEPLOYMENT_ENVIRONMENTS as readonly string[]).includes(value);
}

export function serviceBaseUrl(serviceName: BackendServiceName): string {
  return `http://${SERVICE_INTERNAL_HOSTS[serviceName]}:${SERVICE_PORTS[serviceName]}`;
}
