import { describe, expect, it } from 'vitest';

import {
  EMULATOR_PROFILE_ENV,
  EMULATOR_PROFILE_NAME,
  ENDPOINT_OVERRIDE_ENV,
  applyEndpointOverrides,
  resolvePostmanEndpointProfile
} from '../src/lib/postman/base-urls.js';
import { readActionInputs } from '../src/index.js';
import {
  __resetIdentityMemo,
  crossCheckIdentities,
  runCredentialPreflight
} from '../src/postman/credential-identity.js';

function armed(overrides: Record<string, string>): Record<string, string | undefined> {
  return { [EMULATOR_PROFILE_ENV]: EMULATOR_PROFILE_NAME, ...overrides };
}

const COMPLETE_OVERRIDES = {
  [ENDPOINT_OVERRIDE_ENV.apiBaseUrl]: 'http://127.0.0.1:8081/api',
  [ENDPOINT_OVERRIDE_ENV.bifrostBaseUrl]: 'http://127.0.0.1:8082/bifrost',
  [ENDPOINT_OVERRIDE_ENV.iapubBaseUrl]: 'http://127.0.0.1:8083/iapub'
};

const LIVE = {
  apiBaseUrl: 'https://api.getpostman.com',
  bifrostBaseUrl: 'https://bifrost-premium-https-v4.gw.postman.com',
  iapubBaseUrl: 'https://iapub.postman.co'
};

describe('smoke-flow endpoint defaults', () => {
  it('returns the caller-resolved live hosts when the emulator profile is absent', () => {
    expect(applyEndpointOverrides(LIVE, {})).toEqual(LIVE);
  });

  it('threads the live defaults through the input reader untouched', () => {
    expect(readActionInputs({})).toMatchObject({
      postmanApiBaseUrl: 'https://api.getpostman.com',
      postmanBifrostBaseUrl: 'https://bifrost-premium-https-v4.gw.postman.com',
      postmanIapubBaseUrl: 'https://iapub.postman.co'
    });
    expect(
      readActionInputs({ 'INPUT_POSTMAN-REGION': 'eu' } as NodeJS.ProcessEnv)
    ).toMatchObject({
      postmanApiBaseUrl: 'https://api.eu.postman.com',
      postmanBifrostBaseUrl: 'https://bifrost-premium-https.gw.eu.postman.com',
      postmanIapubBaseUrl: 'https://iapub.eu.postman.co'
    });
  });

  it('routes every credential-bearing host to the EU stack for region eu', () => {
    const eu = resolvePostmanEndpointProfile('prod', 'eu');
    const us = resolvePostmanEndpointProfile('prod', 'us');
    expect(eu).toMatchObject({
      apiBaseUrl: 'https://api.eu.postman.com',
      bifrostBaseUrl: 'https://bifrost-premium-https.gw.eu.postman.com',
      gatewayBaseUrl: 'https://gateway.eu.postman.com',
      iapubBaseUrl: 'https://iapub.eu.postman.co'
    });
    for (const key of ['apiBaseUrl', 'bifrostBaseUrl', 'gatewayBaseUrl', 'iapubBaseUrl'] as const) {
      expect(eu[key], key).not.toBe(us[key]);
    }
  });

  it('interpolates the EU API base URL into credential recovery advice', async () => {
    const mismatch = crossCheckIdentities({
      apiBaseUrl: 'https://api.eu.postman.com',
      pmak: { source: 'pmak/me', teamId: 'team-a' },
      session: { source: 'iapub/sessions', teamId: 'team-b' },
      mode: 'enforce',
      mask: (v) => v
    });
    expect(mismatch.message).toContain('POST https://api.eu.postman.com/service-account-tokens');

    __resetIdentityMemo();
    await expect(
      runCredentialPreflight({
        apiBaseUrl: 'https://api.eu.postman.com',
        iapubBaseUrl: 'https://iapub.eu.postman.co',
        postmanAccessToken: 'expired-eu-token',
        mode: 'enforce',
        mask: (v) => v,
        log: { info: () => undefined, warning: () => undefined },
        fetchImpl: async () => new Response('unauthorized', { status: 401 })
      })
    ).rejects.toThrow('POST https://api.eu.postman.com/service-account-tokens');
  });
});

describe('smoke-flow emulator endpoint overrides', () => {
  it('atomically redirects both runtime hosts', () => {
    expect(applyEndpointOverrides(LIVE, armed(COMPLETE_OVERRIDES))).toEqual({
      apiBaseUrl: 'http://127.0.0.1:8081/api',
      bifrostBaseUrl: 'http://127.0.0.1:8082/bifrost',
      iapubBaseUrl: 'http://127.0.0.1:8083/iapub'
    });
  });

  it('arms the loopback emulator seam through the action and CLI input reader', () => {
    expect(readActionInputs(armed(COMPLETE_OVERRIDES) as NodeJS.ProcessEnv)).toMatchObject({
      postmanApiBaseUrl: 'http://127.0.0.1:8081/api',
      postmanBifrostBaseUrl: 'http://127.0.0.1:8082/bifrost',
      postmanIapubBaseUrl: 'http://127.0.0.1:8083/iapub'
    });
  });

  it.each([
    ['live public API', 'https://api.getpostman.com'],
    ['attacker-controlled host', 'http://collector.example.com:8081']
  ])('refuses a non-loopback %s override in the runtime reader', (_label, value) => {
    expect(() =>
      readActionInputs(
        armed({ ...COMPLETE_OVERRIDES, [ENDPOINT_OVERRIDE_ENV.apiBaseUrl]: value }) as NodeJS.ProcessEnv
      )
    ).toThrow('ENDPOINT_PROFILE_HOST_FORBIDDEN');
  });

  it('normalizes trailing slashes and ignores the selected region', () => {
    const env = armed(
      Object.fromEntries(
        Object.entries(COMPLETE_OVERRIDES).map(([name, value]) => [name, `${value}///`])
      )
    );
    expect(applyEndpointOverrides(LIVE, env)).toEqual({
      apiBaseUrl: 'http://127.0.0.1:8081/api',
      bifrostBaseUrl: 'http://127.0.0.1:8082/bifrost',
      iapubBaseUrl: 'http://127.0.0.1:8083/iapub'
    });
  });
});

describe('smoke-flow emulator override fail-closed validation', () => {
  it('rejects overrides without the arming variable', () => {
    expect(() =>
      applyEndpointOverrides(LIVE, {
        [ENDPOINT_OVERRIDE_ENV.apiBaseUrl]: COMPLETE_OVERRIDES[ENDPOINT_OVERRIDE_ENV.apiBaseUrl]
      })
    ).toThrow('ENDPOINT_PROFILE_NOT_ARMED');
  });

  it.each(['', '   '])('rejects an unarmed %j override before returning live hosts', (value) => {
    expect(() =>
      applyEndpointOverrides(LIVE, { [ENDPOINT_OVERRIDE_ENV.iapubBaseUrl]: value })
    ).toThrow('ENDPOINT_PROFILE_NOT_ARMED');
  });

  it('rejects an empty arming value when an override is present', () => {
    expect(() =>
      applyEndpointOverrides(LIVE, {
        [EMULATOR_PROFILE_ENV]: '  ',
        [ENDPOINT_OVERRIDE_ENV.apiBaseUrl]: COMPLETE_OVERRIDES[ENDPOINT_OVERRIDE_ENV.apiBaseUrl]
      })
    ).toThrow('ENDPOINT_PROFILE_NOT_ARMED');
  });

  it.each(['live', 'prod', 'container', 'Emulator'])('rejects unknown profile %j', (profile) => {
    expect(() => applyEndpointOverrides(LIVE, { [EMULATOR_PROFILE_ENV]: profile })).toThrow(
      'ENDPOINT_PROFILE_UNKNOWN'
    );
  });

  it.each(Object.entries(ENDPOINT_OVERRIDE_ENV))(
    'rejects an armed profile missing %s',
    (_field, omitted) => {
      const env = armed({ ...COMPLETE_OVERRIDES });
      delete env[omitted];
      expect(() => applyEndpointOverrides(LIVE, env)).toThrow('ENDPOINT_PROFILE_OVERRIDE_MISSING');
      expect(() => applyEndpointOverrides(LIVE, env)).toThrow(omitted);
    }
  );

  it.each([
    ['relative URL', 'relative/path'],
    ['non-http scheme', 'ftp://127.0.0.1:8081'],
    ['credentials', 'http://user:pass@127.0.0.1:8081'], // trufflehog:ignore -- placeholder the profile must reject
    ['query string', 'http://127.0.0.1:8081?team=1'],
    ['fragment', 'http://127.0.0.1:8081#fragment'],
    ['whitespace', '   ']
  ])('rejects a malformed %s override', (_label, value) => {
    expect(() =>
      applyEndpointOverrides(
        LIVE,
        armed({ ...COMPLETE_OVERRIDES, [ENDPOINT_OVERRIDE_ENV.apiBaseUrl]: value })
      )
    ).toThrow(/ENDPOINT_PROFILE_OVERRIDE_(INVALID|MISSING)/);
  });

  it.each(Object.entries(ENDPOINT_OVERRIDE_ENV))(
    'names malformed %s override failures',
    (_field, envName) => {
      expect(() =>
        applyEndpointOverrides(
          LIVE,
          armed({ ...COMPLETE_OVERRIDES, [envName]: 'ftp://127.0.0.1:8081' })
        )
      ).toThrow(envName);
    }
  );
});
