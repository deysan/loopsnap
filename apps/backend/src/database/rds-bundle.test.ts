import { X509Certificate } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { readCertificates } from '../config/database-settings.js';
import { RDS_CA_FILE } from './testing/rds-ca-file.js';

// Downloaded on 2027-01-02 from
// https://truststore.pki.rds.amazonaws.com/eu-central-1/eu-central-1-bundle.pem
// AWS publishes no checksum. How it was checked and how to update it: docs/tickets/T-13.8.md.
const ROOTS = {
  'Amazon RDS eu-central-1 Root CA ECC384 G1':
    'AE:69:7D:08:2E:E1:86:2F:71:1E:CA:E3:89:3C:3C:61:3B:73:15:D0:20:F7:46:74:05:15:34:A5:B1:66:D4:7B',
  'Amazon RDS eu-central-1 Root CA RSA2048 G1':
    '3D:8B:08:A7:39:0C:9B:10:D1:90:A6:B3:49:D7:03:AE:00:BA:E4:65:83:64:33:19:C7:FA:CC:F3:E5:DC:4A:8B',
  'Amazon RDS eu-central-1 Root CA RSA4096 G1':
    '31:11:F3:22:E4:48:C2:6E:A2:72:2C:02:E2:97:14:DA:CE:16:D5:C3:93:36:CD:F6:DF:BF:FB:C0:36:8D:53:32',
};
const YEAR_MS = 365 * 24 * 60 * 60_000;

const roots = readCertificates(RDS_CA_FILE)
  .split(/(?=-----BEGIN)/)
  .map((pem) => new X509Certificate(pem));

describe('the CA bundle of RDS', () => {
  it('holds exactly the three roots that were checked', () => {
    const found = roots.map(({ subject, fingerprint256 }) => [
      /^CN=(.*)$/m.exec(subject)?.[1],
      fingerprint256,
    ]);
    expect(Object.fromEntries(found)).toEqual(ROOTS);
    expect(roots).toHaveLength(3);
  });

  it('holds only roots: CAs that signed themselves', () => {
    for (const root of roots) {
      expect(root.ca).toBe(true);
      expect(root.checkIssued(root)).toBe(true);
      expect(root.verify(root.publicKey)).toBe(true);
    }
  });

  it('is valid for another year. If not, download the new one', () => {
    for (const { validTo } of roots) {
      expect(Date.parse(validTo) - Date.now()).toBeGreaterThan(YEAR_MS);
    }
  });
});
