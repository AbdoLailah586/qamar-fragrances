import { registerOTel } from '@vercel/otel';

export function register() {
  try {
    registerOTel({
      serviceName: process.env.VERCEL_PROJECT_NAME || 'qamar-fragrances'
    });
  } catch {
    // OpenTelemetry registration is optional in offline/local unit tests
  }
}
