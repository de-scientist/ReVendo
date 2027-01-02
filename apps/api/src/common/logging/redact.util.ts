const SENSITIVE_PATTERNS = [
  /secret/i,
  /passkey/i,
  /password/i,
  /token/i,
  /authorization/i,
  /cookie/i,
  /daraja/i,
  /mpesa_sandbox_/i,
  /cloudinary.*secret/i,
  /api_?key/i,
  /private_?key/i,
  /smtp_/i,
];

const POSTGRES_URL_PATTERN = /postgres(?:ql)?:\/\/[^\s'"]+/gi;

function redactStringValue(value: string): string {
  let out = value.replace(POSTGRES_URL_PATTERN, 'postgresql://[redacted]');
  if (/\+254\d{9}/.test(out)) {
    // Mask Kenyan phone numbers in logs: +2547XXXXX678 -> +2547***678
    out = out.replace(/(\+254\d)(\d{5})(\d{3})/g, '$1***$3');
  }
  return out;
}

/** Deep-redact sensitive keys from log payloads. Returns a safe clone. */
export function redactSensitive<T>(input: T): T {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') return redactStringValue(input) as unknown as T;
  if (Array.isArray(input)) return input.map((v) => redactSensitive(v)) as unknown as T;
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_PATTERNS.some((re) => re.test(key))) {
        out[key] = '[redacted]';
      } else if (typeof value === 'object' && value !== null) {
        out[key] = redactSensitive(value);
      } else if (typeof value === 'string') {
        out[key] = redactStringValue(value);
      } else {
        out[key] = value;
      }
    }
    return out as T;
  }
  return input;
}
