import {
  EMULATOR_PROFILE_ENV,
  EMULATOR_PROFILE_NAME,
  applyEmulatorEndpointOverrides,
  parsePostmanRegion,
  parsePostmanStack,
  resolvePostmanEndpoints,
  type EndpointEnvironment,
  type PostmanRegion,
  type PostmanStack
} from '@postman-cs/automation-core';

export {
  EMULATOR_PROFILE_ENV,
  EMULATOR_PROFILE_NAME,
  parsePostmanRegion,
  parsePostmanStack
};
export type { EndpointEnvironment, PostmanRegion, PostmanStack };

export interface PostmanEndpointProfile {
  apiBaseUrl: string;
  bifrostBaseUrl: string;
  cliInstallUrl: string;
  gatewayBaseUrl: string;
  iapubBaseUrl: string;
}

function projectEndpointProfile(
  stack: PostmanStack,
  region: PostmanRegion = 'us'
): PostmanEndpointProfile {
  const endpoints = resolvePostmanEndpoints(stack, region);
  return {
    apiBaseUrl: endpoints.apiBaseUrl,
    bifrostBaseUrl: endpoints.bifrostBaseUrl,
    cliInstallUrl: endpoints.cliInstallUrl,
    gatewayBaseUrl: endpoints.gatewayBaseUrl,
    iapubBaseUrl: endpoints.iapubBaseUrl
  };
}

export const POSTMAN_ENDPOINT_PROFILES: Record<PostmanStack, PostmanEndpointProfile> = {
  prod: projectEndpointProfile('prod', 'us'),
  beta: projectEndpointProfile('beta', 'us')
};

export function resolvePostmanEndpointProfile(
  stack: PostmanStack,
  region: PostmanRegion = 'us'
): PostmanEndpointProfile {
  return projectEndpointProfile(stack, region);
}

export const ENDPOINT_OVERRIDE_ENV = {
  apiBaseUrl: 'POSTMAN_TEST_API_BASE_URL',
  bifrostBaseUrl: 'POSTMAN_TEST_BIFROST_BASE_URL',
  iapubBaseUrl: 'POSTMAN_TEST_IAPUB_BASE_URL'
} as const;

export interface OverridableEndpoints {
  apiBaseUrl: string;
  bifrostBaseUrl: string;
  iapubBaseUrl: string;
}

export function applyEndpointOverrides(
  live: OverridableEndpoints,
  env: EndpointEnvironment = process.env
): OverridableEndpoints {
  return applyEmulatorEndpointOverrides(live, ENDPOINT_OVERRIDE_ENV, env, {
    nonLoopbackErrorCode: 'ENDPOINT_PROFILE_HOST_FORBIDDEN'
  });
}
